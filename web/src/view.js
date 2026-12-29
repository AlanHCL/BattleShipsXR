// Three.js objects: the floating sea, the two boards, buttons and the opponent.
import * as THREE from 'three';
import { SIZE, cells } from './fleet.js';
import { kindOf, shipModel } from './ships.js';
import { canvasTexture, carve, carveIcon, carvedMaterial, depthMap, grain } from './wood.js';

const flat = (color, extra) => new THREE.MeshStandardMaterial({ color, flatShading: true, ...extra });

/**
 * A wooden plaque with a brass border and carved lettering; call `set` to
 * change its text. `brass` makes it stand out as the main thing to press.
 */
export function label(width, height, { brass = false, icon = false } = {}) {
  const { g, texture } = canvasTexture(1024, Math.round((1024 * height) / width));
  const { canvas } = g;
  const { d, texture: depth } = depthMap(canvas.width, canvas.height);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), carvedMaterial(texture, depth, { transparent: true }));
  const radius = canvas.height * 0.2;
  let last;
  mesh.set = (text) => {
    if (text === last) return;
    last = text;
    const w = canvas.width;
    const h = canvas.height;
    g.clearRect(0, 0, w, h);
    g.save();
    g.beginPath();
    g.roundRect(0, 0, w, h, radius);
    g.clip();
    grain(g, w, h, brass ? ['#f4cd6a', '#b98322'] : ['#a96c36', '#774420']);
    // Bevel: light along the top edge, shade along the bottom.
    g.fillStyle = 'rgba(255,226,180,0.45)';
    g.fillRect(0, 0, w, h * 0.06);
    g.fillStyle = 'rgba(30,10,0,0.5)';
    g.fillRect(0, h * 0.91, w, h * 0.09);
    g.restore();
    const inset = h * 0.1;
    d.fillStyle = '#fff';
    d.fillRect(0, 0, w, h);
    d.filter = `blur(${h * 0.012}px)`;
    d.strokeStyle = '#000';
    d.lineWidth = Math.max(8, h * 0.06);
    d.beginPath();
    d.roundRect(inset, inset, w - inset * 2, h - inset * 2, radius * 0.6);
    d.stroke();
    d.filter = 'none';
    g.lineWidth = Math.max(5, h * 0.035);
    g.strokeStyle = brass ? '#6b4308' : '#d9a74a';
    g.beginPath();
    g.roundRect(inset, inset, w - inset * 2, h - inset * 2, radius * 0.6);
    g.stroke();
    if (icon) {
      carveIcon(g, d, text, w / 2, h / 2, h * 0.3, brass ? '#2a1704' : '#fff0d0');
      texture.needsUpdate = depth.needsUpdate = true;
      return;
    }
    const lines = text.split('\n');
    const size = Math.min((h * 0.62) / lines.length, 150);
    lines.forEach((line, i) => {
      const y = h / 2 + (i - (lines.length - 1) / 2) * size * 1.1;
      // Cream inlay on wood, dark engraving on brass.
      carve(g, line, w / 2, y, size, w - inset * 3.2, brass ? '#2a1704' : '#fff0d0', d);
    });
    texture.needsUpdate = depth.needsUpdate = true;
  };
  return mesh;
}

export const BUTTON_WIDTH = 0.185;
export const BUTTON_HEIGHT = 0.076;

/** A chunky block with bevelled edges, its back at z = -0.022. */
function carvedBlock(width, height) {
  const bevel = 0.005;
  const x = width / 2 - bevel;
  const y = height / 2 - bevel;
  const r = 0.012;
  const shape = new THREE.Shape()
    .moveTo(-x + r, -y)
    .lineTo(x - r, -y)
    .quadraticCurveTo(x, -y, x, -y + r)
    .lineTo(x, y - r)
    .quadraticCurveTo(x, y, x - r, y)
    .lineTo(-x + r, y)
    .quadraticCurveTo(-x, y, -x, y - r)
    .lineTo(-x, -y + r)
    .quadraticCurveTo(-x, -y, -x + r, -y);
  const block = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 }),
    flat(0x6b3d1a, { flatShading: false, roughness: 0.5 }),
  );
  block.position.z = -0.012 - bevel - 0.0005; // just behind the carved face
  return block;
}

export const ICON_SIZE = 0.092;

/**
 * A carved wooden button, with a `stand` to raise it off the table. With
 * `icon`, it is a square block and `text` names a symbol; `caption` says what
 * it does while something is pointing at it.
 */
export function button(text, onClick, { brass, icon, caption } = {}) {
  const width = icon ? ICON_SIZE : BUTTON_WIDTH;
  const height = icon ? ICON_SIZE : BUTTON_HEIGHT;
  const mesh = label(width - 0.008, height - 0.008, { brass, icon });
  mesh.set(text);
  Object.assign(mesh.userData, { onClick, caption, height });
  mesh.add(carvedBlock(width, height));
  mesh.userData.stand = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 1, 0.03), flat(0x3d200c, { flatShading: false }));
  return mesh;
}

/** Brightens and enlarges a control while something is pointing at it. */
export function highlight(control, on) {
  control.material.color.setScalar(on ? 1.45 : 1);
  if (control.geometry.type === 'PlaneGeometry') control.scale.setScalar(on ? 1.08 : 1);
}

/**
 * A 10x10 grid in its own XY plane, column 0 at the left and row 0 at the top.
 * Lay it flat by rotating it -90 degrees around X.
 */
export function board(cell, color, opacity) {
  const group = new THREE.Group();
  const span = cell * SIZE;
  const surface = new THREE.Mesh(
    new THREE.PlaneGeometry(span, span),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }),
  );
  const points = [];
  for (let i = 0; i <= SIZE; i++) {
    const p = i * cell - span / 2;
    points.push(p, -span / 2, 0.001, p, span / 2, 0.001, -span / 2, p, 0.001, span / 2, p, 0.001);
  }
  const grid = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)),
    new THREE.LineBasicMaterial({ color: 0x9fdcff }),
  );
  const pieces = new THREE.Group();
  group.add(surface, grid, pieces);

  const centre = (x, y) =>
    new THREE.Vector3((x - (SIZE - 1) / 2) * cell, ((SIZE - 1) / 2 - y) * cell, 0);

  // Short-lived bursts live apart from `pieces`, which is rebuilt on every change.
  const effects = new THREE.Group();
  group.add(effects);
  let flames = [];
  let bursts = [];

  const dispose = (object) =>
    object.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  const add = (parent, geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const glow = (color, opacity = 1) =>
    new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1 });

  return {
    group,
    surface,
    centre,
    cellAt(worldPoint) {
      const p = group.worldToLocal(worldPoint.clone());
      const clamp = (v) => Math.min(SIZE - 1, Math.max(0, Math.floor(v)));
      return { x: clamp((p.x + span / 2) / cell), y: clamp((span / 2 - p.y) / cell) };
    },
    clear() {
      for (const piece of [...pieces.children]) {
        pieces.remove(piece);
        dispose(piece);
      }
      flames = [];
    },
    ship(ship, { nth = 0, tint, opacity } = {}) {
      const all = cells(ship);
      const model = shipModel(kindOf(ship.len, nth), ship.len, cell, { tint, opacity });
      model.position.copy(centre(...all[0]).add(centre(...all.at(-1))).multiplyScalar(0.5)).setZ(0.002);
      // Bow to the right, or towards row 0 for an upright ship.
      if (!ship.horizontal) model.rotation.z = Math.PI / 2;
      pieces.add(model);
    },
    /** A hit burns; a miss leaves a white buoy in a ring of foam. */
    peg({ x, y, hit }) {
      const at = centre(x, y);
      if (!hit) {
        add(pieces, new THREE.TorusGeometry(cell * 0.3, cell * 0.035, 6, 20), glow(0xdff6ff, 0.8), at.x, at.y, 0.004);
        add(pieces, new THREE.SphereGeometry(cell * 0.14, 10, 8), flat(0xffffff, { emissive: 0x333333 }), at.x, at.y, cell * 0.14);
        return;
      }
      const flame = (color, radius, height) => {
        const geometry = new THREE.ConeGeometry(cell * radius, cell * height, 7).translate(0, (cell * height) / 2, 0);
        const mesh = add(pieces, geometry, glow(color, 0.9), at.x, at.y, cell * 0.4);
        mesh.rotation.x = Math.PI / 2;
        flames.push({ mesh, phase: x * 7 + y * 3 + radius * 20 });
      };
      flame(0xff4a1c, 0.3, 0.75);
      flame(0xffc21c, 0.17, 0.5);
      add(pieces, new THREE.IcosahedronGeometry(cell * 0.2, 0), glow(0x222222, 0.6), at.x + cell * 0.1, at.y, cell * 1.3);
    },
    marker(x, y, tint) {
      const square = new THREE.Mesh(
        new THREE.PlaneGeometry(cell * 0.9, cell * 0.9),
        new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
      );
      square.position.copy(centre(x, y)).setZ(0.002);
      pieces.add(square);
    },
    /** Debris or spray thrown up where a shell has just landed. */
    burst({ x, y, hit }, delay = 0) {
      const at = centre(x, y);
      const colors = hit ? [0xff5a1c, 0xffc21c, 0x333333] : [0xffffff, 0x9fdcff, 0xdff6ff];
      const parts = new THREE.Group();
      for (let i = 0; i < 28; i++) {
        const bit = add(parts, new THREE.IcosahedronGeometry(cell * (0.06 + Math.random() * 0.1), 0), glow(colors[i % 3], 0.99), at.x, at.y, 0);
        const angle = Math.random() * Math.PI * 2;
        const out = cell * (hit ? 3 : 1.5) * Math.random();
        bit.userData.velocity = new THREE.Vector3(Math.cos(angle) * out, Math.sin(angle) * out, cell * (3 + Math.random() * 6));
      }
      parts.visible = false;
      effects.add(parts);
      bursts.push({ parts, age: -delay, origin: at });
    },
    step(dt, time) {
      for (const { mesh, phase } of flames) {
        const flicker = 0.85 + 0.15 * Math.sin(time * 0.02 + phase) + 0.1 * Math.sin(time * 0.047 + phase);
        mesh.scale.set(1, flicker, 1);
      }
      bursts = bursts.filter((b) => {
        b.age += dt;
        if (b.age < 0) return true;
        b.parts.visible = true;
        for (const bit of b.parts.children) {
          const v = bit.userData.velocity;
          bit.position.set(
            b.origin.x + v.x * b.age,
            b.origin.y + v.y * b.age,
            Math.max(0, v.z * b.age - 9 * cell * b.age * b.age),
          );
          bit.material.opacity = Math.max(0, 1 - b.age);
        }
        if (b.age < 1) return true;
        effects.remove(b.parts);
        dispose(b.parts);
        return false;
      });
    },
  };
}

/** The remote opponent: a head and two hands, driven by their poses. */
export function avatar() {
  const group = new THREE.Group();
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.12, 2), flat(0xffc46b));
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.055, 0.04), flat(0x10202c));
  visor.position.set(0, 0.015, -0.11);
  head.add(visor);
  const hand = () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 1), flat(0xffc46b));
  const parts = { head, left: hand(), right: hand() };
  const targets = {};
  group.add(...Object.values(parts));
  group.visible = false;

  return {
    group,
    set(pose) {
      group.visible = true;
      for (const name in parts) {
        const t = pose[name];
        parts[name].visible = !!t;
        if (!t) continue;
        const first = !targets[name];
        targets[name] = {
          position: new THREE.Vector3(...t.slice(0, 3)),
          rotation: new THREE.Quaternion(...t.slice(3)),
        };
        if (first) parts[name].position.copy(targets[name].position);
      }
    },
    /** Smooths the gaps between network updates. */
    step(dt) {
      const k = 1 - Math.exp(-dt * 15);
      for (const name in targets) {
        parts[name].position.lerp(targets[name].position, k);
        parts[name].quaternion.slerp(targets[name].rotation, k);
      }
    },
  };
}
