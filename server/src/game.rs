//! Battleships rules. Pure logic with no networking, so it is easy to test.

use serde::{Deserialize, Serialize};

pub const SIZE: u8 = 10;
pub const FLEET: [u8; 5] = [5, 4, 3, 3, 2];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ship {
    pub x: u8,
    pub y: u8,
    pub len: u8,
    pub horizontal: bool,
}

impl Ship {
    pub fn cells(&self) -> impl Iterator<Item = (u8, u8)> + '_ {
        (0..self.len).map(move |i| {
            if self.horizontal {
                (self.x.saturating_add(i), self.y)
            } else {
                (self.x, self.y.saturating_add(i))
            }
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Shot {
    pub x: u8,
    pub y: u8,
    pub hit: bool,
}

#[derive(Default)]
pub struct Player {
    pub ships: Vec<Ship>,
    /// Shots this player has fired at the opponent.
    pub shots: Vec<Shot>,
}

impl Player {
    pub fn ready(&self) -> bool {
        !self.ships.is_empty()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Placing,
    Playing,
    Over,
}

pub struct Game {
    pub players: [Player; 2],
    pub phase: Phase,
    pub turn: usize,
    pub winner: Option<usize>,
    first: usize,
}

impl Default for Game {
    fn default() -> Self {
        Self::new()
    }
}

impl Game {
    pub fn new() -> Self {
        Game {
            players: Default::default(),
            phase: Phase::Placing,
            turn: 0,
            winner: None,
            first: 0,
        }
    }

    pub fn place(&mut self, seat: usize, ships: Vec<Ship>) -> Result<(), &'static str> {
        if self.phase != Phase::Placing {
            return Err("the game has already started");
        }
        validate_fleet(&ships)?;
        self.players[seat].ships = ships;
        if self.players.iter().all(Player::ready) {
            self.phase = Phase::Playing;
            self.turn = self.first;
        }
        Ok(())
    }

    pub fn fire(&mut self, seat: usize, x: u8, y: u8) -> Result<Shot, &'static str> {
        if self.phase != Phase::Playing {
            return Err("the game is not in play");
        }
        if self.turn != seat {
            return Err("it is not your turn");
        }
        if x >= SIZE || y >= SIZE {
            return Err("that square is off the board");
        }
        if self.players[seat]
            .shots
            .iter()
            .any(|s| (s.x, s.y) == (x, y))
        {
            return Err("you already fired there");
        }
        let target = 1 - seat;
        let hit = self.players[target]
            .ships
            .iter()
            .any(|s| s.cells().any(|c| c == (x, y)));
        let shot = Shot { x, y, hit };
        self.players[seat].shots.push(shot);

        if self.sunk_ships(target).len() == FLEET.len() {
            self.phase = Phase::Over;
            self.winner = Some(seat);
        } else {
            self.turn = target;
        }
        Ok(shot)
    }

    /// Ships belonging to `seat` that the opponent has completely destroyed.
    pub fn sunk_ships(&self, seat: usize) -> Vec<Ship> {
        let shots = &self.players[1 - seat].shots;
        self.players[seat]
            .ships
            .iter()
            .filter(|ship| ship.cells().all(|c| shots.iter().any(|s| (s.x, s.y) == c)))
            .copied()
            .collect()
    }

    /// Starts a new round; the other player moves first this time.
    pub fn rematch(&mut self) -> Result<(), &'static str> {
        if self.phase != Phase::Over {
            return Err("the game is not over yet");
        }
        let first = 1 - self.first;
        *self = Game::new();
        self.first = first;
        Ok(())
    }
}

fn validate_fleet(ships: &[Ship]) -> Result<(), &'static str> {
    let mut lengths: Vec<u8> = ships.iter().map(|s| s.len).collect();
    lengths.sort_unstable_by(|a, b| b.cmp(a));
    if lengths != FLEET {
        return Err("wrong set of ships");
    }
    let mut taken = [[false; SIZE as usize]; SIZE as usize];
    for ship in ships {
        for (x, y) in ship.cells() {
            if x >= SIZE || y >= SIZE {
                return Err("a ship is off the board");
            }
            if std::mem::replace(&mut taken[y as usize][x as usize], true) {
                return Err("ships overlap");
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fleet() -> Vec<Ship> {
        FLEET
            .iter()
            .enumerate()
            .map(|(row, &len)| Ship {
                x: 0,
                y: row as u8,
                len,
                horizontal: true,
            })
            .collect()
    }

    fn started() -> Game {
        let mut g = Game::new();
        g.place(0, fleet()).unwrap();
        g.place(1, fleet()).unwrap();
        g
    }

    #[test]
    fn rejects_bad_fleets() {
        let mut g = Game::new();
        let mut overlap = fleet();
        overlap[1].y = 0;
        assert!(g.place(0, overlap).is_err());
        let mut off = fleet();
        off[0].x = 8;
        assert!(g.place(0, off).is_err());
        let mut huge = fleet();
        huge[0].x = 255;
        assert!(g.place(0, huge).is_err());
        assert!(g.place(0, fleet()[1..].to_vec()).is_err());
        assert_eq!(g.phase, Phase::Placing);
    }

    #[test]
    fn enforces_turns_and_repeat_shots() {
        let mut g = started();
        assert!(g.fire(1, 0, 0).is_err());
        assert!(g.fire(0, 10, 0).is_err());
        assert!(g.fire(0, 0, 0).unwrap().hit);
        assert!(!g.fire(1, 9, 9).unwrap().hit);
        assert!(g.fire(0, 0, 0).is_err());
    }

    #[test]
    fn sinking_the_fleet_wins_and_rematch_swaps_first_turn() {
        let mut g = started();
        let targets: Vec<_> = fleet()
            .iter()
            .flat_map(|s| s.cells().collect::<Vec<_>>())
            .collect();
        for (i, &(x, y)) in targets.iter().enumerate() {
            g.fire(0, x, y).unwrap();
            if g.phase == Phase::Playing {
                // Opponent wastes shots on empty rows.
                g.fire(1, (i % 10) as u8, 9 - (i / 10) as u8).unwrap();
            }
        }
        assert_eq!(g.winner, Some(0));
        assert_eq!(g.sunk_ships(1).len(), 5);
        g.rematch().unwrap();
        g.place(0, fleet()).unwrap();
        g.place(1, fleet()).unwrap();
        assert_eq!(g.turn, 1);
    }
}
