import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLEET, fits, randomFill } from '../src/fleet.js';

test('random fleets are always legal', () => {
  for (let i = 0; i < 200; i++) {
    const ships = randomFill([]);
    assert.deepEqual(ships.map((s) => s.len), FLEET);
    ships.forEach((ship, n) => assert.ok(fits(ships.slice(0, n), ship)));
  }
});

test('rejects overlap and off-board ships', () => {
  const ship = { x: 0, y: 0, len: 5, horizontal: true };
  assert.equal(fits([ship], { x: 2, y: 0, len: 2, horizontal: false }), false);
  assert.equal(fits([], { ...ship, x: 6 }), false);
});
