import * as THREE from 'three';
import { FLEET, fits, randomFill } from './fleet.js';
import { connect } from './net.js';
import { avatar, board, button, environment, label } from './view.js';

const $ = (id) => document.getElementById(id);
const DISTANCE = 0.65; // from the player to the middle of the table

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
  camera.lookAt(0, 1.1, -DISTANCE);
}
deskView();
scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x35483a, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(2, 4, 1);
scene.add(sun);

const world = environment();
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

const opponent = avatar();
table.add(opponent.group);

const buttons = {
  rotate: button('Rotate ship', () => rotate()),
  random: button('Random', () => setDraft(randomFill(draft))),
  clear: button('Clear', () => setDraft([])),
  ready: button('Ready', () => net.send({ type: 'place', ships: draft })),
  rematch: button('Play again', () => net.send({ type: 'rematch' })),
  align: button('Align room', () => startAlign()),
  recentre: button('Recentre', () => recentre()),
};
Object.values(buttons).forEach((b) => {
  b.rotation.y = -0.5;
  mySide.add(b);
});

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
  table.position.set(0, 0, -DISTANCE);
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
}

function redraw() {
  ocean.clear();
  radar.clear();
  if (view) {
    const ships = view.you_ready ? view.ships : draft;
    ships.forEach((s) => ocean.ship(s));
    view.incoming.forEach((s) => ocean.peg(s));
    view.enemy_ships.forEach((s) => radar.ship(s, 0xb0563f));
    view.shots.forEach((s) => radar.peg(s));
  }
  const preview = ghost();
  if (preview) ocean.ship(preview, fits(draft, preview) ? 0x57e08a : 0xff5050, 0.6);
  if (view?.your_turn && hover?.board === radar) radar.marker(hover.x, hover.y, 0xffe066);

  const shown = [];
  if (placing()) {
    shown.push(buttons.rotate, buttons.random, buttons.clear);
    if (draft.length === FLEET.length) shown.push(buttons.ready);
  }
  if (view?.phase === 'over') shown.push(buttons.rematch);
  if (renderer.xr.isPresenting) {
    shown.push(buttons.recentre);
    if (arSession && view?.mode === 'together') shown.push(buttons.align);
  }
  Object.values(buttons).forEach((b) => (b.visible = shown.includes(b)));
  shown.forEach((b, i) => b.position.set(0.39, 1.2 - i * 0.065, 0.22));
  refreshStatus();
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
  const targets = [...Object.values(buttons).filter((b) => b.visible), ocean.surface, radar.surface];
  const hit = raycaster.intersectObjects(targets, false)[0];
  if (!hit) return null;
  if (hit.object.userData.onClick) return { button: hit.object, distance: hit.distance };
  const target = hit.object === ocean.surface ? ocean : radar;
  return { board: target, ...target.cellAt(hit.point), distance: hit.distance };
}

function setHover(next) {
  const key = (h) => (h?.board ? `${h.board === ocean}${h.x},${h.y}` : '');
  const changed = key(next) !== key(hover);
  hover = next;
  if (changed) redraw();
}

function click(target) {
  if (target?.button) target.button.userData.onClick();
  else if (target?.board === ocean && placing()) {
    hover = target;
    const ship = ghost();
    if (ship && fits(draft, ship)) setDraft([...draft, ship]);
    else redraw();
  } else if (target?.board === radar && view?.your_turn) {
    net.send({ type: 'fire', x: target.x, y: target.y });
  }
}

function aim(event) {
  const pointer = new THREE.Vector2((event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2);
  raycaster.setFromCamera(pointer, camera);
  return pick();
}
renderer.domElement.addEventListener('pointermove', (e) => setHover(aim(e)));
renderer.domElement.addEventListener('pointerdown', (e) => e.button === 0 && click(aim(e)));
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
  ray.addEventListener('disconnected', () => (controller.source = null));
  ray.addEventListener('select', () => (aligning ? touch(controller) : click(aimController(controller))));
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

/** Puts the table in front of wherever the player is now standing. */
function recentre() {
  const head = camera.getWorldPosition(new THREE.Vector3());
  const forward = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  table.position.set(head.x, 0, head.z).addScaledVector(forward, DISTANCE);
  table.rotation.y = Math.atan2(-forward.x, -forward.z) - seat * Math.PI;
}

// ---------- entering XR ----------
let arSession = false;

async function enter(mode) {
  try {
    const session = await navigator.xr.requestSession(mode, {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['hand-tracking'],
    });
    arSession = mode === 'immersive-ar';
    world.visible = !arSession;
    session.addEventListener('end', () => {
      arSession = false;
      aligning = null;
      world.visible = true;
      deskView();
      seatTable();
      redraw();
    });
    await renderer.xr.setSession(session);
    redraw();
  } catch (error) {
    flash(`Could not start XR: ${error.message}`);
  }
}

for (const [id, mode] of [['enter-ar', 'immersive-ar'], ['enter-vr', 'immersive-vr']]) {
  $(id).onclick = () => enter(mode);
  navigator.xr?.isSessionSupported(mode).then((ok) => ($(id).disabled = !ok));
}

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
  if (view?.mode !== 'remote' || !view.opponent_connected) return;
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
  if (renderer.xr.isPresenting) {
    // Copy the headset pose into `camera` now; otherwise it lags until render.
    renderer.xr.updateCamera(camera);
    if (needsRecentre && camera.position.lengthSq() > 0) {
      recentre();
      needsRecentre = false;
    }
    let pointed = null;
    for (const controller of controllers) {
      const target = controller.source && aimController(controller);
      controller.line.visible = !!controller.source;
      controller.line.scale.z = target?.distance ?? 1;
      pointed ||= target;
    }
    setHover(pointed);
  }
  opponent.step(clock.getDelta());
  renderer.render(scene, camera);
});

seatTable();
redraw();

// Lets an automated browser test find squares on screen.
if (import.meta.env.DEV) {
  window.debug = {
    worldOfButton: (name) => buttons[name].getWorldPosition(new THREE.Vector3()).toArray(),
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
