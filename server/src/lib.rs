pub mod ai;
pub mod game;
pub mod protocol;
pub mod rooms;

use std::{path::Path, sync::Arc, time::Duration};

use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        State,
    },
    response::Response,
    routing::get,
    Router,
};
use futures_util::{SinkExt, StreamExt};
use tokio::sync::mpsc;
use tower_http::services::ServeDir;

use protocol::{ClientMsg, ServerMsg};
use rooms::{Membership, Outbox, Rooms};

/// Clients ping every 20 s, so a minute of silence means the link is dead.
const IDLE_TIMEOUT: Duration = Duration::from_secs(60);
/// A pause before the computer fires, so the player can follow the game.
const BOT_DELAY: Duration = Duration::from_millis(900);

/// The whole web service: `/ws` for the game, everything else from `static_dir`.
pub fn app(static_dir: impl AsRef<Path>) -> Router {
    let rooms = Arc::new(Rooms::default());

    let sweeper = Arc::downgrade(&rooms);
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(60));
        loop {
            tick.tick().await;
            match sweeper.upgrade() {
                Some(rooms) => rooms.sweep(),
                None => break,
            }
        }
    });

    Router::new()
        .route("/ws", get(upgrade))
        .route("/healthz", get(|| async { "ok" }))
        .fallback_service(ServeDir::new(static_dir))
        .with_state(rooms)
}

async fn upgrade(ws: WebSocketUpgrade, State(rooms): State<Arc<Rooms>>) -> Response {
    ws.max_message_size(4096)
        .on_upgrade(move |socket| serve_socket(socket, rooms))
}

async fn serve_socket(socket: WebSocket, rooms: Arc<Rooms>) {
    let (mut sink, mut stream) = socket.split();
    let (tx, mut rx) = mpsc::channel::<ServerMsg>(64);

    let writer = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            let Ok(json) = serde_json::to_string(&msg) else {
                continue;
            };
            if sink.send(Message::Text(json.into())).await.is_err() {
                break;
            }
        }
    });

    let mut member: Option<Membership> = None;
    while let Ok(Some(Ok(message))) = tokio::time::timeout(IDLE_TIMEOUT, stream.next()).await {
        let Message::Text(text) = message else {
            continue;
        };
        let result = match serde_json::from_str::<ClientMsg>(&text) {
            Ok(msg) => handle(msg, &rooms, &tx, &mut member),
            Err(_) => Err("unrecognised message"),
        };
        if let Err(message) = result {
            let _ = tx.try_send(ServerMsg::Error {
                message: message.to_string(),
            });
        }
    }

    if let Some(member) = member {
        rooms.disconnect(&member);
    }
    writer.abort();
}

fn handle(
    msg: ClientMsg,
    rooms: &Arc<Rooms>,
    tx: &Outbox,
    member: &mut Option<Membership>,
) -> Result<(), &'static str> {
    let joined = match msg {
        ClientMsg::Create { mode } => rooms.create(mode, tx.clone())?,
        ClientMsg::Join { code } => rooms.join(&code, tx.clone())?,
        ClientMsg::Resume { code, token } => rooms.resume(&code, &token, tx.clone())?,
        ClientMsg::Ping => {
            let _ = tx.try_send(ServerMsg::Pong);
            return Ok(());
        }
        other => {
            let member = member.as_ref().ok_or("join a game first")?;
            let bot_to_move = match other {
                ClientMsg::Place { ships } => rooms.act(member, |g, seat| g.place(seat, ships))?,
                ClientMsg::Fire { x, y } => {
                    rooms.act(member, |g, seat| g.fire(seat, x, y).map(drop))?
                }
                ClientMsg::Rematch => rooms.act(member, |g, _| g.rematch())?,
                ClientMsg::Pose { pose } => {
                    rooms.relay_pose(member, pose);
                    false
                }
                _ => unreachable!("handled above"),
            };
            if bot_to_move {
                let (rooms, code) = (rooms.clone(), member.code.clone());
                tokio::spawn(async move {
                    tokio::time::sleep(BOT_DELAY).await;
                    rooms.bot_turn(&code);
                });
            }
            return Ok(());
        }
    };
    if let Some(previous) = member.replace(joined) {
        rooms.disconnect(&previous);
    }
    Ok(())
}
