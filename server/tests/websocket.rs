//! Two real WebSocket clients against a running server.

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tokio_tungstenite::{connect_async, tungstenite::Message, MaybeTlsStream, WebSocketStream};

type Client = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;

async fn server() -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, battleships_server::app(".")).await });
    format!("ws://{addr}/ws")
}

async fn send(c: &mut Client, v: Value) {
    c.send(Message::text(v.to_string())).await.unwrap();
}

/// Reads until a message of the given type arrives.
async fn recv(c: &mut Client, kind: &str) -> Value {
    let wait = async {
        loop {
            let msg = c.next().await.unwrap().unwrap();
            let v: Value = serde_json::from_str(msg.to_text().unwrap()).unwrap();
            if v["type"] == kind {
                return v;
            }
        }
    };
    tokio::time::timeout(std::time::Duration::from_secs(5), wait)
        .await
        .expect("timed out")
}

fn fleet() -> Value {
    json!([5, 4, 3, 3, 2]
        .iter()
        .enumerate()
        .map(|(y, len)| json!({"x": 0, "y": y, "len": len, "horizontal": true}))
        .collect::<Vec<_>>())
}

#[tokio::test]
async fn play_hide_ships_and_resume() {
    let url = server().await;
    let (mut a, _) = connect_async(&url).await.unwrap();
    let (mut b, _) = connect_async(&url).await.unwrap();

    send(&mut a, json!({"type": "create", "mode": "remote"})).await;
    let joined = recv(&mut a, "joined").await;
    let code = joined["code"].as_str().unwrap().to_string();
    send(&mut b, json!({"type": "join", "code": code.to_lowercase()})).await;
    recv(&mut b, "joined").await;

    let (mut c, _) = connect_async(&url).await.unwrap();
    send(&mut c, json!({"type": "join", "code": code})).await;
    assert_eq!(recv(&mut c, "error").await["message"], "that game is full");

    send(&mut a, json!({"type": "place", "ships": fleet()})).await;
    send(&mut b, json!({"type": "place", "ships": fleet()})).await;
    let state = loop {
        let s = recv(&mut b, "state").await;
        if s["phase"] == "playing" {
            break s;
        }
    };
    assert_eq!(state["enemy_ships"], json!([]));
    assert_eq!(state["your_turn"], false);

    send(&mut b, json!({"type": "fire", "x": 0, "y": 0})).await;
    assert_eq!(
        recv(&mut b, "error").await["message"],
        "it is not your turn"
    );
    send(&mut a, json!({"type": "fire", "x": 0, "y": 0})).await;
    let state = recv(&mut b, "state").await;
    assert_eq!(state["incoming"], json!([{"x": 0, "y": 0, "hit": true}]));

    let pose = json!({"head": [0, 1.6, 0, 0, 0, 0, 1], "left": null, "right": null});
    send(&mut a, json!({"type": "pose", "pose": pose})).await;
    recv(&mut b, "peer_pose").await;

    a.close(None).await.unwrap();
    assert_eq!(recv(&mut b, "state").await["opponent_connected"], false);
    let (mut a, _) = connect_async(&url).await.unwrap();
    send(
        &mut a,
        json!({"type": "resume", "code": code, "token": joined["token"]}),
    )
    .await;
    recv(&mut a, "joined").await;
    let state = recv(&mut a, "state").await;
    assert_eq!(state["shots"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn play_against_the_computer() {
    let url = server().await;
    let (mut a, _) = connect_async(&url).await.unwrap();
    send(&mut a, json!({"type": "create", "mode": "computer"})).await;
    let code = recv(&mut a, "joined").await["code"].clone();
    let state = recv(&mut a, "state").await;
    assert_eq!(state["opponent_ready"], true);
    assert_eq!(state["opponent_connected"], true);

    let (mut b, _) = connect_async(&url).await.unwrap();
    send(&mut b, json!({"type": "join", "code": code})).await;
    assert_eq!(recv(&mut b, "error").await["message"], "that game is full");

    send(&mut a, json!({"type": "place", "ships": fleet()})).await;
    assert_eq!(recv(&mut a, "state").await["your_turn"], true);
    send(&mut a, json!({"type": "fire", "x": 0, "y": 0})).await;
    assert_eq!(recv(&mut a, "state").await["your_turn"], false);
    let state = recv(&mut a, "state").await;
    assert_eq!(state["your_turn"], true);
    assert_eq!(state["incoming"].as_array().unwrap().len(), 1);
    assert_eq!(state["enemy_ships"], json!([]));
}
