//! JSON messages exchanged over the WebSocket.

use serde::{Deserialize, Serialize};

use crate::game::{Phase, Ship, Shot};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Both players share one physical room, so no avatar is drawn.
    Together,
    #[default]
    Remote,
    /// One player against the server.
    Computer,
}

/// Position and orientation: x, y, z, qx, qy, qz, qw, relative to the table.
pub type Transform = [f32; 7];

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Pose {
    pub head: Transform,
    pub left: Option<Transform>,
    pub right: Option<Transform>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMsg {
    Create { mode: Mode },
    Join { code: String },
    Resume { code: String, token: String },
    Place { ships: Vec<Ship> },
    Fire { x: u8, y: u8 },
    Rematch,
    Pose { pose: Pose },
    Ping,
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMsg {
    Joined {
        code: String,
        token: String,
        seat: usize,
    },
    State(StateView),
    PeerPose {
        pose: Pose,
    },
    Error {
        message: String,
    },
    Pong,
}

/// What one player is allowed to know. Unsunk enemy ships are never sent.
#[derive(Debug, Serialize)]
pub struct StateView {
    pub mode: Mode,
    pub phase: Phase,
    pub your_turn: bool,
    pub you_won: Option<bool>,
    pub you_ready: bool,
    pub opponent_ready: bool,
    pub opponent_connected: bool,
    pub ships: Vec<Ship>,
    pub shots: Vec<Shot>,
    pub incoming: Vec<Shot>,
    pub enemy_ships: Vec<Ship>,
}
