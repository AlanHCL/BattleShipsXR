//! The computer opponent. It aims using only what a human player would know.

use rand::{seq::IndexedRandom, RngExt};

use crate::game::{Player, Ship, FLEET, SIZE};

pub fn random_fleet() -> Vec<Ship> {
    let mut rng = rand::rng();
    let mut ships: Vec<Ship> = Vec::new();
    while ships.len() < FLEET.len() {
        let ship = Ship {
            x: rng.random_range(0..SIZE),
            y: rng.random_range(0..SIZE),
            len: FLEET[ships.len()],
            horizontal: rng.random(),
        };
        let clear = ship.cells().all(|(x, y)| {
            x < SIZE && y < SIZE && !ships.iter().any(|s| s.cells().any(|c| c == (x, y)))
        });
        if clear {
            ships.push(ship);
        }
    }
    ships
}

/// Picks the next square. `sunk` is the enemy ships already announced as sunk.
///
/// With a damaged ship afloat it shoots next to the hit, preferring to extend a
/// line. Otherwise it searches every other square, since no ship is shorter
/// than two.
pub fn choose_shot(me: &Player, sunk: &[Ship]) -> Option<(u8, u8)> {
    let fired = |x: i8, y: i8| me.shots.iter().any(|s| (s.x as i8, s.y as i8) == (x, y));
    let open_hit = |x: i8, y: i8| {
        me.shots.iter().any(|s| {
            s.hit
                && (s.x as i8, s.y as i8) == (x, y)
                && !sunk
                    .iter()
                    .any(|ship| ship.cells().any(|c| c == (s.x, s.y)))
        })
    };

    let mut extend = Vec::new();
    let mut beside = Vec::new();
    let mut search = Vec::new();
    let mut any = Vec::new();
    for y in 0..SIZE as i8 {
        for x in 0..SIZE as i8 {
            if fired(x, y) {
                continue;
            }
            let cell = (x as u8, y as u8);
            any.push(cell);
            if (x + y) % 2 == 0 {
                search.push(cell);
            }
            for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                if open_hit(x + dx, y + dy) {
                    beside.push(cell);
                    if open_hit(x + 2 * dx, y + 2 * dy) {
                        extend.push(cell);
                    }
                }
            }
        }
    }

    let mut rng = rand::rng();
    [extend, beside, search, any]
        .iter()
        .find_map(|choices| choices.choose(&mut rng).copied())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::{Game, Phase, Shot};

    #[test]
    fn follows_up_hits_in_a_line() {
        let hit = |x| Shot { x, y: 4, hit: true };
        let me = Player {
            shots: vec![hit(4), hit(5)],
            ..Player::default()
        };
        for _ in 0..50 {
            assert!(matches!(choose_shot(&me, &[]), Some((3 | 6, 4))));
        }
    }

    #[test]
    fn always_finishes_a_game_without_illegal_shots() {
        for _ in 0..200 {
            let mut game = Game::new();
            game.place(0, random_fleet()).unwrap();
            game.place(1, random_fleet()).unwrap();
            while game.phase == Phase::Playing {
                let seat = game.turn;
                let sunk = game.sunk_ships(1 - seat);
                let (x, y) = choose_shot(&game.players[seat], &sunk).unwrap();
                game.fire(seat, x, y).unwrap();
            }
        }
    }
}
