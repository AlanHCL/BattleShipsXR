import * as THREE from 'three';
import './flat.css';
import { flatView } from './flat.js';
import { FLEET, cells, fits, randomFill } from './fleet.js';
import { RADIUS, woodenTable } from './furniture.js';
import { connect } from './net.js';
import * as sound from './sound.js';
import { environment } from './sea.js';
import { avatar, board, button, highlight, label } from './view.js';
import { edgeCarving } from './wood.js';

const $ = (id) => document.getElementById(id);
// From the player to the middle of the table, and how far it is raised or
// lowered. The player's own adjustments are remembered on their device.
const DEFAULT_PLACE = { distance: 1.0, height: 0 };
const place = { ...DEFAULT_PLACE, ...JSON.parse(localStorage.getItem('battleships-table') ?? '{}') };
const DESK_DISTANCE = 0.65;

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.05, 100);
/** The seated view used outside a headset. */
function deskView() {
  camera.position.set(0, 1.75, 0.65);
  camera.lookAt(0, 1.1, -DESK_DISTANCE);
  // A headset overwrites the lens settings, so put them back.
  camera.fov = 65;
  camera.zoom = 1;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
deskView();
scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x35483a, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(2, 4, 1);
scene.add(sun);

const surroundings = environment();
const world = surroundings.group;
scene.add(world);

// `table` is the frame both players share; `mySide` turns my things to face me.
const table = new THREE.Group();
const mySide = new THREE.Group();
table.add(mySide);
scene.add(table);

const ocean = board(0.05, 0x14608c, 0.75);
ocean.group.position.set(0, 0.85, 0.3);
ocean.group.rotation.x = -Math.PI / 2;
const radar = board(0.055, 0x0b2b40, 0.55);
radar.group.position.set(0, 1.28, -0.12);
const status = label(0.62, 0.14);
status.position.set(0, 1.66, -0.12);
mySide.add(ocean.group, radar.group, status);
// Just under the boards, so they rest on it without flickering.
const furniture = woodenTable(ocean.group.position.y - 0.005);
table.add(furniture.group);

const opponent = avatar();
table.add(opponent.group);

/** A square button showing a symbol instead of words. */
function symbol(name, caption, onClick) {
  return button(name, onClick, { icon: true, caption });
}

const buttons = {
  rotate: button('Rotate ship', () => rotate()),
  random: button('Random', () => setDraft(randomFill(draft))),
  clear: button('Clear', () => setDraft([])),
  ready: button('Ready', () => net.send({ type: 'place', ships: draft }), { brass: true }),
  rematch: button('Play again', () => net.send({ type: 'rematch' }), { brass: true }),
  align: button('Align room', () => startAlign()),
  farther: symbol('farther', 'Move farther', () => nudge(0.15, 0)),
  closer: symbol('closer', 'Move closer', () => nudge(-0.15, 0)),
  higher: symbol('raise', 'Raise', () => nudge(0, 0.08)),
  lower: symbol('lower', 'Lower', () => nudge(0, -0.08)),
  recentre: symbol('recentre', 'Recentre', () => recentre()),
  scenery: symbol('waves', 'Show sea', () => setScenery(!world.visible)),
  sound: symbol('music', 'Sound on', () => {
    sound.toggleMute();
    redraw();
  }),
  exit: symbol('exit', 'Leave XR', () => renderer.xr.getSession()?.end()),
};
// The buttons stand on the tabletop, tipped up like a lectern and turned
// towards your seat, so they can be read without leaning over.
const TABLETOP = ocean.group.position.y - 0.005;
const TILT = 0.56; // back from upright, in radians
Object.values(buttons).forEach((b) => {
  b.rotation.order = 'YXZ';
  b.rotation.x = -TILT;
  mySide.add(b, b.userData.stand);
});

const caption = label(0.24, 0.05);
caption.position.set(-0.43, TABLETOP + 0.3, -0.06);
caption.rotation.y = 0.3;
caption.visible = false;
mySide.add(caption);

// The move bar and the menu are carved into the edge of the table itself.
const edge = { top: TABLETOP, radius: RADIUS };
// Hold the trigger (or pinch) on this one to drag the whole table around.
const handle = edgeCarving('≡  HOLD TO MOVE  ≡', -0.12, 0.6, edge);
handle.userData.onClick = () => {};
// This opens and closes the left-hand column, which is otherwise out of the way.
let menuOpen = false;
const menuButton = edgeCarving('MENU', 0.36, 0.26, edge);
menuButton.userData.onClick = () => {
  menuOpen = !menuOpen;
  redraw();
};
mySide.add(handle, menuButton);

// ---------- game state ----------
let seat = 0;
let code = '';
let view = null; // latest state from the server
let draft = []; // ships being placed
let horizontal = true;
let hover = null; // { board, x, y }
let notice = '';
let noticeTimer;
let online = false;
let aligning = null; // points touched so far, while calibrating

function seatTable() {
  mySide.rotation.y = seat * Math.PI;
  table.rotation.y = -seat * Math.PI;
  table.position.set(0, 0, -DESK_DISTANCE);
}

function flash(text) {
  notice = text;
  $('message').textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    notice = '';
    $('message').textContent = '';
    refreshStatus();
  }, 4000);
  refreshStatus();
}

const placing = () => view?.phase === 'placing' && !view.you_ready;

function setDraft(ships) {
  if (!placing()) return;
  draft = ships;
  redraw();
}

function rotate() {
  horizontal = !horizontal;
  redraw();
}

const ghost = () =>
  placing() && hover?.board === ocean && draft.length < FLEET.length
    ? { x: hover.x, y: hover.y, len: FLEET[draft.length], horizontal }
    : null;

function statusText() {
  if (!online) return 'Reconnecting…';
  if (aligning) return `Touch mark ${aligning.length ? 'B' : 'A'}\nthen pull the trigger`;
  if (!view) return 'Create or join a game';
  if (notice) return notice;
  if (view.phase === 'over') return view.you_won ? 'You won!' : 'Your fleet was sunk';
  if (!view.opponent_connected) return `Waiting for opponent\nCode: ${code}`;
  if (view.phase === 'placing') {
    if (view.you_ready) return 'Waiting for their ships';
    return draft.length < FLEET.length ? `Place your ship of length ${FLEET[draft.length]}` : 'Press Ready';
  }
  if (view.your_turn) return 'Your turn: pick a target';
  return view.mode === 'computer' ? "Computer's turn" : "Opponent's turn";
}

function refreshStatus() {
  status.set(statusText());
  flat?.status(statusText());
}

/** Draws ships, telling the two ships of length 3 apart. */
function drawShips(target, ships, options) {
  const seen = {};
  for (const ship of ships) {
    const nth = (seen[ship.len] = (seen[ship.len] ?? -1) + 1);
    target.ship(ship, { nth, ...options });
  }
}

/** Names the symbol being pointed at, above the block of symbols. */
function showCaption() {
  const text = hover?.button?.visible && hover.button.userData.caption;
  caption.visible = !!text;
  if (text) caption.set(text);
}

function redraw() {
  ocean.clear();
  radar.clear();
  if (view) {
    drawShips(ocean, view.you_ready ? view.ships : draft);
    view.incoming.forEach((s) => ocean.peg(s));
    drawShips(radar, view.enemy_ships, { tint: 0xb0563f });
    view.shots.forEach((s) => radar.peg(s));
  }
  const preview = ghost();
  if (preview) {
    const nth = draft.filter((s) => s.len === preview.len).length;
    ocean.ship(preview, { nth, tint: fits(draft, preview) ? 0x57e08a : 0xff5050, opacity: 0.6 });
  }
  if (view?.your_turn && hover?.board === radar) radar.marker(hover.x, hover.y, 0xffe066);

  const game = [];
  if (placing()) {
    game.push(buttons.rotate, buttons.random, buttons.clear);
    if (draft.length === FLEET.length) game.push(buttons.ready);
  }
  if (view?.phase === 'over') game.push(buttons.rematch);

  const inXr = renderer.xr.isPresenting;
  const settings = [];
  if (inXr && arSession && !world.visible && view?.mode === 'together') game.push(buttons.align);
  if (inXr && menuOpen) {
    settings.push(buttons.farther, buttons.closer, buttons.higher, buttons.lower, buttons.recentre);
    if (arSession) settings.push(buttons.scenery);
    settings.push(buttons.sound, buttons.exit);
  } else if (!inXr) {
    settings.push(buttons.sound);
  }
  // The eye looks through to your room; the waves bring back the sea.
  buttons.scenery.set(world.visible ? 'eye' : 'waves');
  buttons.scenery.userData.caption = world.visible ? 'Show my room' : 'Show the sea';
  buttons.sound.set(sound.isMuted() ? 'muted' : 'music');
  buttons.sound.userData.caption = sound.isMuted() ? 'Sound is off' : 'Sound is on';
  handle.visible = menuButton.visible = inXr;

  Object.values(buttons).forEach((b) => (b.visible = false));
  // Each row further back stands a step higher, so none hides another. Words
  // go in one column on the right; symbols sit in pairs on the left.
  const lay = (list, columns) => {
    const rows = Math.ceil(list.length / columns.length);
    list.forEach((b, i) => {
      const x = columns[i % columns.length];
      const back = rows - 1 - Math.floor(i / columns.length); // the first items are furthest away
      const { height, stand } = b.userData;
      const z = 0.24 - back * (height + 0.018);
      const raise = 0.004 + back * height * 0.4;
      b.position.set(x, TABLETOP + raise + (height / 2) * Math.cos(TILT) + 0.01, z);
      b.rotation.y = -Math.sign(x) * 0.3;
      const tall = raise + 0.012;
      stand.scale.y = tall;
      stand.position.set(x, TABLETOP + tall / 2, z - 0.022);
      stand.rotation.y = b.rotation.y;
    });
  };
  lay(game, [0.385]);
  lay(settings, settings.length > 1 ? [-0.48, -0.37] : [-0.38]);
  [...game, ...settings].forEach((b) => (b.visible = true));
  Object.values(buttons).forEach((b) => (b.userData.stand.visible = b.visible));
  showCaption();
  updateFlat();
  refreshStatus();
}

/** Sounds and splashes for whatever changed since the last update. */
function announce(before, now) {
  if (!before) return;
  const shot = (list, old, target) => {
    if (list.length !== old.length + 1) return null;
    const last = list.at(-1);
    sound.play('fire');
    sound.play(last.hit ? 'hit' : 'miss', 0.35);
    target.burst(last, 0.35);
    return last;
  };
  const mine = shot(now.shots, before.shots, radar);
  const theirs = shot(now.incoming, before.incoming, ocean);
  const wrecked = (v) =>
    v.ships.filter((s) => cells(s).every(([x, y]) => v.incoming.some((i) => i.x === x && i.y === y))).length;
  const sank = (mine && now.enemy_ships.length > before.enemy_ships.length) || (theirs && wrecked(now) > wrecked(before));
  if (sank) sound.play('sunk', 0.6);
  if (now.phase === 'over' && before.phase !== 'over') sound.play(now.you_won ? 'win' : 'lose', 1.6);
  else if (now.your_turn && !before.your_turn) sound.play('turn', theirs ? 1.1 : 0);
}

// ---------- network ----------
const net = connect({
  onStatus(up) {
    online = up;
    refreshStatus();
  },
  onMessage(msg) {
    if (msg.type === 'joined') {
      const firstTime = msg.code !== code;
      ({ seat, code } = msg);
      if (firstTime) {
        draft = [];
        seatTable();
      }
      $('code').textContent = code;
      $('lobby').hidden = true;
      $('game').hidden = false;
    } else if (msg.type === 'state') {
      if (msg.phase === 'placing' && view?.phase === 'over') draft = [];
      announce(view, msg);
      view = msg;
      // There is nobody to share a code with when playing the computer.
      $('invite').hidden = view.mode === 'computer';
      if (view.mode === 'together' || !view.opponent_connected) opponent.group.visible = false;
      redraw();
    } else if (msg.type === 'peer_pose') {
      if (view?.mode === 'remote') opponent.set(msg.pose);
    } else if (msg.type === 'error') {
      if (msg.message === 'that game has expired') {
        net.forget();
        showLobby();
      }
      flash(msg.message);
    }
  },
});

function showLobby() {
  view = null;
  code = '';
  draft = [];
  opponent.group.visible = false;
  $('lobby').hidden = false;
  $('game').hidden = true;
  redraw();
}

$('create-computer').onclick = () => net.request({ type: 'create', mode: 'computer' });
$('create-together').onclick = () => net.request({ type: 'create', mode: 'together' });
$('create-remote').onclick = () => net.request({ type: 'create', mode: 'remote' });
$('join').onclick = () => net.request({ type: 'join', code: $('join-code').value });
$('leave').onclick = () => {
  net.leave();
  showLobby();
};

// ---------- pointing and clicking ----------
const raycaster = new THREE.Raycaster();

/** What the ray is on: a visible button or a board square. */
function pick() {
  const targets = [...Object.values(buttons), handle, menuButton].filter((b) => b.visible).concat(ocean.surface, radar.surface);
  const hit = raycaster.intersectObjects(targets, false)[0];
  if (!hit) return null;
  if (hit.object.userData.onClick) return { button: hit.object, distance: hit.distance };
  const target = hit.object === ocean.surface ? ocean : radar;
  return { board: target, ...target.cellAt(hit.point), distance: hit.distance };
}

function setHover(next) {
  if (next?.button !== hover?.button) {
    if (hover?.button) highlight(hover.button, false);
    if (next?.button) highlight(next.button, true);
  }
  const key = (h) => (h?.board ? `${h.board === ocean}${h.x},${h.y}` : '');
  const changed = key(next) !== key(hover);
  hover = next;
  showCaption();
  if (changed) redraw();
}

function click(target) {
  if (target?.button) {
    if (target.button !== handle) sound.play('click');
    target.button.userData.onClick();
  } else if (target?.board === ocean && placing()) {
    hover = target;
    placeAt(target.x, target.y);
  } else if (target?.board === radar) {
    fireAt(target.x, target.y);
  }
}

/** Puts the next ship of the fleet with its end on this square, if it fits. */
function placeAt(x, y) {
  if (!placing() || draft.length >= FLEET.length) return false;
  const ship = { x, y, len: FLEET[draft.length], horizontal };
  if (!fits(draft, ship)) {
    redraw();
    return false;
  }
  sound.play('place');
  notice = '';
  setDraft([...draft, ship]);
  return true;
}

function fireAt(x, y) {
  if (view?.your_turn && !view.shots.some((s) => s.x === x && s.y === y)) net.send({ type: 'fire', x, y });
}

// ---------- the flat 2D view ----------
// Phones start in it; anyone can switch, and the choice is remembered.
const onPhone =
  matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600 && !/OculusBrowser/.test(navigator.userAgent);
let preferFlat = (localStorage.getItem('battleships-view') ?? (onPhone ? 'flat' : '3d')) === 'flat';

const flat = flatView($('flat'), {
  place(x, y) {
    if (placing() && draft.length < FLEET.length && !placeAt(x, y)) flash("That ship won't fit there");
  },
  fire: fireAt,
  rotate,
  undo: () => setDraft(draft.slice(0, -1)),
  random: () => setDraft(randomFill(draft.length < FLEET.length ? draft : [])),
  ready: () => net.send({ type: 'place', ships: draft }),
  rematch: () => net.send({ type: 'rematch' }),
  sound: () => {
    sound.toggleMute();
    redraw();
  },
  view3d: () => chooseView(false),
  leave: () => $('leave').click(),
});

function chooseView(flatWanted) {
  preferFlat = flatWanted;
  localStorage.setItem('battleships-view', flatWanted ? 'flat' : '3d');
  redraw();
}

const showingFlat = () => preferFlat && !!view && !renderer.xr.isPresenting;

function updateFlat() {
  $('flat').hidden = !showingFlat();
  $('menu').hidden = showingFlat();
  // Once the game is over the server reveals the whole enemy fleet.
  flat.update({ view, draft, code, horizontal, placing: placing(), muted: sound.isMuted() });
}
$('use-flat').onclick = () => chooseView(true);

function aim(event) {
  const pointer = new THREE.Vector2((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2);
  raycaster.setFromCamera(pointer, camera);
  return pick();
}
renderer.domElement.addEventListener('pointermove', (e) => setHover(aim(e)));
renderer.domElement.addEventListener('pointerdown', (e) => e.button === 0 && click(aim(e)));
$('start').onclick = () => {
  $('splash').classList.add('gone');
  sound.play('turn');
};

// Audio may only start from a user gesture.
addEventListener('pointerdown', () => sound.unlock(), { capture: true });
addEventListener('keydown', (e) => e.key.toLowerCase() === 'r' && e.target.tagName !== 'INPUT' && rotate());
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------- XR controllers and hands ----------
const controllers = [0, 1].map((i) => {
  const ray = renderer.xr.getController(i);
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
    new THREE.LineBasicMaterial({ color: 0xffffff }),
  );
  ray.add(line);
  const controller = { ray, line, grip: renderer.xr.getControllerGrip(i), hand: renderer.xr.getHand(i), source: null };
  ray.addEventListener('connected', (e) => (controller.source = e.data));
  ray.addEventListener('disconnected', () => {
    controller.source = null;
    if (drag?.controller === controller) endDrag();
  });
  ray.addEventListener('selectstart', () => {
    sound.unlock();
    const target = !aligning && aimController(controller);
    if (target?.button === handle) startDrag(controller, target.distance);
  });
  ray.addEventListener('selectend', () => drag?.controller === controller && endDrag());
  ray.addEventListener('select', () => {
    if (drag?.controller === controller) return; // releasing the handle
    if (aligning) touch(controller);
    else click(aimController(controller));
  });
  ray.addEventListener('squeezestart', () => rotate());
  scene.add(ray, controller.grip, controller.hand);
  return controller;
});

function aimController({ ray }) {
  raycaster.ray.origin.setFromMatrixPosition(ray.matrixWorld);
  raycaster.ray.direction.set(0, 0, -1).transformDirection(ray.matrixWorld);
  return pick();
}

// ---------- lining up two headsets in one room ----------
// WebXR cannot share a coordinate system between headsets, so both players
// touch the same two real marks and build the table from them.
function startAlign() {
  aligning = [];
  refreshStatus();
}

function touch(controller) {
  const tip = controller.source?.hand ? controller.hand.joints['index-finger-tip'] : controller.ray;
  if (!tip) return;
  aligning.push(tip.getWorldPosition(new THREE.Vector3()));
  if (aligning.length === 2) {
    const [a, b] = aligning;
    aligning = null;
    if (Math.hypot(a.x - b.x, a.z - b.z) < 0.3) return flash('Marks too close\nTry again');
    table.position.addVectors(a, b).multiplyScalar(0.5);
    // Marks on a real table put the ships on it; marks on the floor do not.
    const height = table.position.y;
    table.position.y = height > 0.4 ? height - ocean.group.position.y : 0;
    table.rotation.y = Math.atan2(a.x - b.x, a.z - b.z);
    flash('Room aligned');
  }
  refreshStatus();
}

// ---------- moving the table ----------
let drag = null;

const headPosition = () => camera.getWorldPosition(new THREE.Vector3());

function savePlace() {
  localStorage.setItem('battleships-table', JSON.stringify(place));
}

/** Records where the table now is, so it returns there next time. */
function rememberPlace() {
  const head = headPosition();
  place.distance = Math.hypot(table.position.x - head.x, table.position.z - head.z);
  place.height = table.position.y;
  savePlace();
}

/** Pushes the table away from (or pulls it towards) the player, and up or down. */
function nudge(farther, up) {
  const head = headPosition();
  const away = new THREE.Vector3(table.position.x - head.x, 0, table.position.z - head.z);
  const distance = away.length();
  const next = THREE.MathUtils.clamp(distance + farther, 0.4, 2.5);
  away.setLength(next - distance);
  table.position.add(away);
  table.position.y = THREE.MathUtils.clamp(table.position.y + up, -0.7, 0.8);
  rememberPlace();
}

/** Puts the table in front of wherever the player is now standing. */
function recentre() {
  const head = headPosition();
  const forward = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  table.position.set(head.x, place.height, head.z).addScaledVector(forward, place.distance);
  table.rotation.y = Math.atan2(-forward.x, -forward.z) - seat * Math.PI;
}

function rayOf({ ray }) {
  const origin = new THREE.Vector3().setFromMatrixPosition(ray.matrixWorld);
  const direction = new THREE.Vector3(0, 0, -1).transformDirection(ray.matrixWorld);
  return { origin, direction, yaw: Math.atan2(-direction.x, -direction.z) };
}

function startDrag(controller, distance) {
  const { origin, direction, yaw } = rayOf(controller);
  const grabbed = origin.addScaledVector(direction, distance);
  drag = { controller, distance, yaw, offset: table.position.clone().sub(grabbed), turn: table.rotation.y };
}

/** The table follows the pointing ray, and turns as the player's aim swings. */
function moveDrag() {
  const { origin, direction, yaw } = rayOf(drag.controller);
  const turned = yaw - drag.yaw;
  table.position
    .copy(drag.offset)
    .applyAxisAngle(THREE.Object3D.DEFAULT_UP, turned)
    .add(origin.addScaledVector(direction, drag.distance));
  table.rotation.y = drag.turn + turned;
}

function endDrag() {
  drag = null;
  rememberPlace();
}

/** Thumbsticks: forward and back change the distance, left and right turn it. */
let stickMoved = false;
function thumbsticks(dt) {
  let farther = 0;
  let turn = 0;
  for (const { source } of controllers) {
    const [, , x = 0, y = 0] = source?.gamepad?.axes ?? [];
    if (Math.abs(y) > 0.3) farther -= y;
    if (Math.abs(x) > 0.5) turn -= x;
  }
  if (turn) table.rotation.y += turn * dt;
  if (farther) nudge(farther * dt * 0.8, 0);
  else if (stickMoved) rememberPlace();
  stickMoved = !!farther;
}

// ---------- entering XR ----------
let arSession = false; // a passthrough-capable session, whatever it is showing
let canPassthrough = false;

function setScenery(visible) {
  world.visible = visible;
  sound.setSea(visible);
  aligning = null;
  redraw();
}

/**
 * Where the headset can do passthrough, the sea view uses that kind of session
 * too, so the player can switch between the two without leaving XR.
 */
async function enter(sea) {
  sound.unlock();
  const mode = canPassthrough ? 'immersive-ar' : 'immersive-vr';
  try {
    const session = await navigator.xr.requestSession(mode, {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['hand-tracking'],
    });
    arSession = mode === 'immersive-ar';
    await renderer.xr.setSession(session);
    setScenery(sea || !arSession);
  } catch (error) {
    flash(`Could not start XR: ${error.message}`);
  }
}

renderer.xr.addEventListener('sessionend', () => {
  arSession = false;
  drag = null;
  aligning = null;
  menuOpen = false;
  world.visible = true;
  sound.setSea(false);
  // Three restores the canvas after this event, so tidy up on the next tick.
  setTimeout(() => {
    deskView();
    renderer.setSize(innerWidth, innerHeight);
    seatTable();
    redraw();
  });
});

$('enter-ar').onclick = () => enter(false);
$('enter-vr').onclick = () => enter(true);
navigator.xr?.isSessionSupported('immersive-ar').then((ok) => {
  canPassthrough = ok;
  $('enter-ar').disabled = !ok;
  if (ok) $('enter-vr').disabled = false;
});
navigator.xr?.isSessionSupported('immersive-vr').then((ok) => ok && ($('enter-vr').disabled = false));

// ---------- frame loop ----------
const inverse = new THREE.Matrix4();
const local = new THREE.Matrix4();
const position = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const scale = new THREE.Vector3();

/** An object's pose relative to the shared table. */
function transform(object) {
  local.multiplyMatrices(inverse, object.matrixWorld).decompose(position, rotation, scale);
  return [...position.toArray(), ...rotation.toArray()].map((n) => Math.round(n * 1000) / 1000);
}

function sendPose() {
  if (view?.mode !== 'remote' || !view.opponent_connected || showingFlat()) return;
  inverse.copy(table.matrixWorld).invert();
  const pose = { head: transform(camera), left: null, right: null };
  for (const { source, grip } of controllers) {
    if (source?.handedness === 'left' || source?.handedness === 'right') {
      pose[source.handedness] = transform(grip);
    }
  }
  net.send({ type: 'pose', pose });
}
setInterval(sendPose, 100);

const clock = new THREE.Timer();
let needsRecentre = false;
renderer.xr.addEventListener('sessionstart', () => (needsRecentre = true));
renderer.setAnimationLoop((time) => {
  clock.update(time);
  const dt = Math.min(clock.getDelta(), 0.1);
  if (renderer.xr.isPresenting) {
    // Copy the headset pose into `camera` now; otherwise it lags until render.
    renderer.xr.updateCamera(camera);
    if (needsRecentre && camera.position.lengthSq() > 0) {
      recentre();
      needsRecentre = false;
    }
    if (drag) moveDrag();
    else thumbsticks(dt);
    let pointed = null;
    for (const controller of controllers) {
      const target = controller.source && aimController(controller);
      controller.line.visible = !!controller.source;
      controller.line.scale.z = target?.distance ?? 1;
      // With two hands pointing, a button wins over whatever else is aimed at.
      if (!pointed?.button) pointed = target?.button ? target : (pointed ?? target);
    }
    setHover(pointed);
  }
  opponent.step(dt);
  furniture.stand(table.position.y);
  if (world.visible) surroundings.update(time / 1000);
  ocean.step(dt, time);
  radar.step(dt, time);
  if (!showingFlat()) renderer.render(scene, camera); // save the phone's battery
});

seatTable();
redraw();

// Lets an automated browser test find squares on screen.
if (import.meta.env.DEV) {
  window.debug = {
    worldOfButton(name) {
      const control = { handle, menu: menuButton }[name] ?? buttons[name];
      return control.localToWorld((control.userData.middle ?? new THREE.Vector3()).clone()).toArray();
    },
    sea: () => world.visible,
    shown: () => Object.keys(buttons).filter((n) => buttons[n].visible).join(' '),
    presenting: () => renderer.xr.isPresenting,
    worldOfCell(name, x, y) {
      const b = { ocean, radar }[name];
      return b.group.localToWorld(b.centre(x, y)).toArray();
    },
    table: () => [...table.position.toArray(), table.rotation.y].map((n) => +n.toFixed(3)),
    buttonAt(name) {
      const p = buttons[name].getWorldPosition(new THREE.Vector3()).project(camera);
      return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight];
    },
    screenOf(name, x, y) {
      const b = { ocean, radar }[name];
      const p = b.group.localToWorld(b.centre(x, y)).project(camera);
      return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight];
    },
    state: () => ({ view, draft, avatar: opponent.group.visible }),
  };
}
