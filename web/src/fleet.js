// Ship placement helpers. The server re-checks everything; these drive the UI.
export const SIZE = 10;
export const FLEET = [5, 4, 3, 3, 2];

export function cells({ x, y, len, horizontal }) {
  return Array.from({ length: len }, (_, i) => (horizontal ? [x + i, y] : [x, y + i]));
}

export function fits(ships, ship) {
  const taken = new Set(ships.flatMap(cells).map(String));
  return cells(ship).every(
    ([x, y]) => x >= 0 && y >= 0 && x < SIZE && y < SIZE && !taken.has(String([x, y])),
  );
}

/** Keeps the ships already placed and adds the rest at random. */
export function randomFill(placed, random = Math.random) {
  for (;;) {
    const ships = [...placed];
    for (let attempt = 0; ships.length < FLEET.length && attempt < 500; attempt++) {
      const ship = {
        x: Math.floor(random() * SIZE),
        y: Math.floor(random() * SIZE),
        len: FLEET[ships.length],
        horizontal: random() < 0.5,
      };
      if (fits(ships, ship)) ships.push(ship);
    }
    if (ships.length === FLEET.length) return ships;
    placed = [];
  }
}
