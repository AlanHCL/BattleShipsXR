// The flat 2D boards, for phones and anyone without a headset.
import { SIZE, cells } from './fleet.js';

const LETTERS = 'ABCDEFGHIJ';

function grid(element, name, onTap) {
  const squares = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const square = document.createElement('button');
      square.type = 'button';
      square.dataset.x = x;
      square.dataset.y = y;
      square.onclick = () => onTap(x, y);
      squares.push(square);
      element.append(square);
    }
  }
  let previous = [];
  return {
    draw({ fleet, shots, sunk = [] }) {
      const occupied = new Map();
      for (const ship of fleet) {
        const all = cells(ship);
        all.forEach(([x, y], i) => {
          const end = i === 0 ? 'stern' : i === all.length - 1 ? 'bow' : '';
          occupied.set(`${x},${y}`, `ship ${ship.horizontal ? 'across' : 'down'} ${end}`);
        });
      }
      const wrecks = new Set(sunk.flatMap(cells).map(String));
      const latest = shots.length > previous.length ? shots.at(-1) : null;
      previous = shots;
      squares.forEach((square, i) => {
        const x = i % SIZE;
        const y = Math.floor(i / SIZE);
        const shot = shots.find((s) => s.x === x && s.y === y);
        const state = shot ? (shot.hit ? 'hit' : 'miss') : '';
        const fresh = latest?.x === x && latest?.y === y ? 'fresh' : '';
        square.className = [occupied.get(`${x},${y}`), wrecks.has(`${x},${y}`) ? 'sunk' : '', state, fresh].join(' ');
        square.setAttribute('aria-label', `${name} ${LETTERS[x]}${y + 1} ${state || (occupied.has(`${x},${y}`) ? 'ship' : 'water')}`);
      });
    },
  };
}

/** `actions` handles taps; `update` redraws from the game's current state. */
export function flatView(root, actions) {
  const find = (id) => root.querySelector(`#flat-${id}`);
  const mine = grid(find('mine'), 'Your sea', actions.place);
  const theirs = grid(find('theirs'), 'Enemy sea', actions.fire);
  for (const id of ['rotate', 'undo', 'random', 'ready', 'rematch', 'sound', 'view3d', 'leave']) {
    find(id).onclick = actions[id];
  }

  return {
    status(text) {
      find('status').textContent = text;
    },
    update({ view, draft, code, horizontal, placing, muted }) {
      if (!view) return;
      const enemySunk = view.enemy_ships;
      mine.draw({ fleet: view.you_ready ? view.ships : draft, shots: view.incoming });
      theirs.draw({ fleet: enemySunk, shots: view.shots, sunk: enemySunk });
      root.dataset.stage = view.phase === 'placing' ? 'placing' : 'playing';
      root.dataset.turn = view.your_turn ? 'yours' : 'theirs';
      find('code').textContent = view.mode === 'computer' ? 'Playing the computer' : `Game code ${code}`;
      find('rotate').textContent = horizontal ? 'Ship: across ↔' : 'Ship: down ↕';
      find('sound').textContent = muted ? 'Unmute' : 'Mute';
      for (const id of ['rotate', 'undo', 'random']) find(id).hidden = !placing;
      find('undo').disabled = draft.length === 0;
      find('ready').hidden = !placing || draft.length < 5;
      find('rematch').hidden = view.phase !== 'over';
    },
  };
}
