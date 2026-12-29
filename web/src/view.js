// Three.js objects: the floating sea, the two boards, buttons and the opponent.
import * as THREE from 'three';
import { SIZE, cells } from './fleet.js';

const flat = (color, extra) => new THREE.MeshStandardMaterial({ color, flatShading: true, ...extra });

/** A plane showing canvas-drawn text; call `set` to change it. */
export function label(width, height, background = '#0b2234') {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.round((1024 * height) / width);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true }),
  );
  let last;
  mesh.set = (text) => {
    if (text === last) return;
    last = text;
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = background;
    g.beginPath();
    g.roundRect(0, 0, canvas.width, canvas.height, 40);
    g.fill();
    g.fillStyle = '#e8f4ff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const lines = text.split('\n');
    const size = Math.min(canvas.height / (lines.length + 0.6), 130);
    g.font = `600 ${size}px system-ui, sans-serif`;
    lines.forEach((line, i) => {
      const y = canvas.height / 2 + (i - (lines.length - 1) / 2) * size * 1.15;
      g.fillText(line, canvas.width / 2, y, canvas.width - 40);
    });
    texture.needsUpdate = true;
  };
  return mesh;
}

export function button(text, onClick) {
  const mesh = label(0.17, 0.055, '#15527a');
  mesh.set(text);
  mesh.userData.onClick = onClick;
  return mesh;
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
        piece.traverse((o) => {
          o.geometry?.dispose();
          o.material?.dispose();
        });
      }
    },
    ship(ship, tint = 0x8a97a3, opacity = 1) {
      const all = cells(ship);
      const middle = centre(...all[0]).add(centre(...all.at(-1))).multiplyScalar(0.5);
      const long = ship.len * cell - cell * 0.2;
      const short = cell * 0.55;
      const material = flat(tint, { transparent: opacity < 1, opacity });
      const hull = new THREE.Mesh(new THREE.CapsuleGeometry(short / 2, long - short, 3, 8), material);
      if (ship.horizontal) hull.rotation.z = Math.PI / 2;
      hull.scale.z = 0.6;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(cell * 0.4, cell * 0.4, cell * 0.5), material);
      tower.position.z = cell * 0.25;
      const model = new THREE.Group();
      model.add(hull, tower);
      model.position.copy(middle).setZ(cell * 0.18);
      pieces.add(model);
    },
    peg({ x, y, hit }) {
      const peg = new THREE.Mesh(
        new THREE.IcosahedronGeometry(cell * (hit ? 0.3 : 0.18), 1),
        flat(hit ? 0xff5a36 : 0xffffff, { emissive: hit ? 0x7a1500 : 0x222222 }),
      );
      peg.position.copy(centre(x, y)).setZ(cell * (hit ? 0.6 : 0.2));
      pieces.add(peg);
    },
    marker(x, y, tint) {
      const square = new THREE.Mesh(
        new THREE.PlaneGeometry(cell * 0.9, cell * 0.9),
        new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
      );
      square.position.copy(centre(x, y)).setZ(0.002);
      pieces.add(square);
    },
  };
}

/** Sky, sea and floating rocks. Hidden in passthrough, where the room shows. */
export function environment() {
  const group = new THREE.Group();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(60, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float h; void main(){ gl_FragColor = vec4(mix(vec3(.55,.75,.9), vec3(.03,.10,.28), smoothstep(-.05,.6,h)),1.); }',
    }),
  );
  const sea = new THREE.Mesh(new THREE.CircleGeometry(60, 48), flat(0x0d4f73, { roughness: 0.4 }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -6;
  // The platform the player stands on.
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.2, 0.2, 10), flat(0x5b4a3a));
  deck.position.set(0, -0.101, -0.65);
  group.add(sky, sea, deck);
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2;
    const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5 + (i % 3) * 0.4), flat(0x6f7f6a));
    const radius = 9 + (i % 4) * 3;
    rock.position.set(Math.cos(angle) * radius, (i % 5) - 1, Math.sin(angle) * radius);
    group.add(rock);
  }
  return group;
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
