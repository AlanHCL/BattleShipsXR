//! In-memory rooms: two seats and one game each. Nothing is persisted.

use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

use rand::RngExt;
use tokio::sync::mpsc;

use crate::{
    ai,
    game::{Game, Phase},
    protocol::{Mode, Pose, ServerMsg, StateView},
};

/// The seat the server plays in [`Mode::Computer`].
const BOT: usize = 1;
const MAX_ROOMS: usize = 500;
const EMPTY_ROOM_TTL: Duration = Duration::from_secs(10 * 60);
/// Letters that are hard to confuse when read out loud or in a headset.
const CODE_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ";

pub type Outbox = mpsc::Sender<ServerMsg>;

struct Seat {
    token: String,
    /// `None` while the player is disconnected.
    tx: Option<Outbox>,
}

struct Room {
    mode: Mode,
    game: Game,
    seats: [Option<Seat>; 2],
    empty_since: Option<Instant>,
}

impl Room {
    fn view(&self, seat: usize) -> StateView {
        let game = &self.game;
        let other = 1 - seat;
        let me = &game.players[seat];
        let opponent = &game.players[other];
        StateView {
            mode: self.mode,
            phase: game.phase,
            your_turn: game.phase == Phase::Playing && game.turn == seat,
            you_won: game.winner.map(|w| w == seat),
            you_ready: me.ready(),
            opponent_ready: opponent.ready(),
            opponent_connected: self.mode == Mode::Computer
                || self.seats[other].as_ref().is_some_and(|s| s.tx.is_some()),
            ships: me.ships.clone(),
            shots: me.shots.clone(),
            incoming: opponent.shots.clone(),
            enemy_ships: if game.phase == Phase::Over {
                opponent.ships.clone()
            } else {
                game.sunk_ships(other)
            },
        }
    }

    fn send(&self, seat: usize, msg: ServerMsg) {
        if let Some(tx) = self.seats[seat].as_ref().and_then(|s| s.tx.as_ref()) {
            // A full queue means a stalled client; it gets fresh state on resume.
            let _ = tx.try_send(msg);
        }
    }

    /// Lets the computer lay out its fleet whenever a round is being set up.
    fn ready_bot(&mut self) {
        let waiting = self.game.phase == Phase::Placing && !self.game.players[BOT].ready();
        if self.mode == Mode::Computer && waiting {
            let placed = self.game.place(BOT, ai::random_fleet());
            debug_assert!(placed.is_ok());
        }
    }

    fn bot_to_move(&self) -> bool {
        self.mode == Mode::Computer && self.game.phase == Phase::Playing && self.game.turn == BOT
    }

    fn broadcast_state(&self) {
        for seat in 0..2 {
            self.send(seat, ServerMsg::State(self.view(seat)));
        }
    }
}

/// Which seat a connection currently occupies.
#[derive(Clone)]
pub struct Membership {
    pub code: String,
    pub seat: usize,
    tx: Outbox,
}

#[derive(Default)]
pub struct Rooms(Mutex<HashMap<String, Room>>);

impl Rooms {
    pub fn create(&self, mode: Mode, tx: Outbox) -> Result<Membership, &'static str> {
        let mut rooms = self.0.lock().unwrap();
        if rooms.len() >= MAX_ROOMS {
            return Err("the server is full, try again later");
        }
        let code = loop {
            let code = random_code();
            if !rooms.contains_key(&code) {
                break code;
            }
        };
        let room = rooms.entry(code.clone()).or_insert(Room {
            mode,
            game: Game::new(),
            seats: [None, None],
            empty_since: None,
        });
        room.ready_bot();
        Ok(sit(room, code, 0, random_token(), tx))
    }

    pub fn join(&self, code: &str, tx: Outbox) -> Result<Membership, &'static str> {
        let code = code.trim().to_ascii_uppercase();
        let mut rooms = self.0.lock().unwrap();
        let room = rooms.get_mut(&code).ok_or("no game with that code")?;
        let seat = room
            .seats
            .iter()
            .position(Option::is_none)
            .filter(|_| room.mode != Mode::Computer)
            .ok_or("that game is full")?;
        Ok(sit(room, code, seat, random_token(), tx))
    }

    pub fn resume(&self, code: &str, token: &str, tx: Outbox) -> Result<Membership, &'static str> {
        let mut rooms = self.0.lock().unwrap();
        let room = rooms.get_mut(code).ok_or("that game has expired")?;
        let seat = room
            .seats
            .iter()
            .position(|s| s.as_ref().is_some_and(|s| s.token == token))
            .ok_or("that game has expired")?;
        Ok(sit(room, code.to_string(), seat, token.to_string(), tx))
    }

    /// Runs a game action for a member, then tells both players the result.
    /// Returns whether the computer now needs to take its turn.
    pub fn act(
        &self,
        member: &Membership,
        action: impl FnOnce(&mut Game, usize) -> Result<(), &'static str>,
    ) -> Result<bool, &'static str> {
        let mut rooms = self.0.lock().unwrap();
        let room = current_room(&mut rooms, member).ok_or("you are not in a game")?;
        action(&mut room.game, member.seat)?;
        room.ready_bot();
        room.broadcast_state();
        Ok(room.bot_to_move())
    }

    pub fn bot_turn(&self, code: &str) {
        let mut rooms = self.0.lock().unwrap();
        let Some(room) = rooms.get_mut(code).filter(|r| r.bot_to_move()) else {
            return;
        };
        let sunk = room.game.sunk_ships(1 - BOT);
        if let Some((x, y)) = ai::choose_shot(&room.game.players[BOT], &sunk) {
            if room.game.fire(BOT, x, y).is_ok() {
                room.broadcast_state();
            }
        }
    }

    pub fn relay_pose(&self, member: &Membership, pose: Pose) {
        let mut rooms = self.0.lock().unwrap();
        if let Some(room) = current_room(&mut rooms, member) {
            room.send(1 - member.seat, ServerMsg::PeerPose { pose });
        }
    }

    pub fn disconnect(&self, member: &Membership) {
        let mut rooms = self.0.lock().unwrap();
        if let Some(room) = current_room(&mut rooms, member) {
            if let Some(seat) = room.seats[member.seat].as_mut() {
                seat.tx = None;
            }
            if room.seats.iter().flatten().all(|s| s.tx.is_none()) {
                room.empty_since = Some(Instant::now());
            }
            room.broadcast_state();
        }
    }

    pub fn sweep(&self) {
        self.0.lock().unwrap().retain(|_, room| {
            room.empty_since
                .is_none_or(|since| since.elapsed() < EMPTY_ROOM_TTL)
        });
    }
}

/// The member's room, unless a newer connection has since taken over the seat.
fn current_room<'a>(
    rooms: &'a mut HashMap<String, Room>,
    member: &Membership,
) -> Option<&'a mut Room> {
    let room = rooms.get_mut(&member.code)?;
    let tx = room.seats[member.seat].as_ref()?.tx.as_ref()?;
    tx.same_channel(&member.tx).then_some(room)
}

fn sit(room: &mut Room, code: String, seat: usize, token: String, tx: Outbox) -> Membership {
    room.seats[seat] = Some(Seat {
        token: token.clone(),
        tx: Some(tx.clone()),
    });
    room.empty_since = None;
    room.send(
        seat,
        ServerMsg::Joined {
            code: code.clone(),
            token,
            seat,
        },
    );
    room.broadcast_state();
    Membership { code, seat, tx }
}

fn random_code() -> String {
    let mut rng = rand::rng();
    (0..4)
        .map(|_| CODE_ALPHABET[rng.random_range(0..CODE_ALPHABET.len())] as char)
        .collect()
}

fn random_token() -> String {
    format!("{:032x}", rand::rng().random::<u128>())
}
