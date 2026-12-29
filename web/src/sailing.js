// A three-masted sailing ship that circles the deck, riding the swell.
import * as THREE from 'three';
import { bake } from './islands.js';
import { WAVE_PACE, waveCalls, waveHeight } from './waves.js';

const COURSE = 9.8; // radius of its circle, inside the nearest island
const SPEED = 0.85; // metres a second
const LENGTH = 4.6;
const BRACE = 0.65; // how far the yards are swung towards the deck

const material = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });

/** The hull, built from cross-sections: full amidships, sharp at the bow (+X). */
function hullGeometry(low, high) {
  const stations = 24;
  const ribs = 8;
  const positions = [];
  const index = [];
  for (let i = 0; i <= stations; i++) {
    const t = i / stations; // 0 at the stern, 1 at the bow
    const beam = 0.62 * Math.sin(Math.PI * (0.22 + 0.78 * t)) ** 0.7;
    const sheer = 0.16 * (2 * t - 1) ** 2; // the deck line rises at both ends
    for (let j = 0; j <= ribs; j++) {
      // From one gunwale, under the keel, to the other.
      const around = -1 + (2 * j) / ribs;
      const depth = low + (high - low) * Math.abs(around);
      const width = beam * Math.sign(around) * Math.min(1, Math.abs(around) * 1.6) ** 0.5;
      positions.push((t - 0.5) * LENGTH, depth + sheer * Math.abs(around), width);
    }
  }
  const row = ribs + 1;
  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < ribs; j++) {
      const a = i * row + j;
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  for (let j = 1; j < ribs; j++) index.push(0, j, j + 1); // the flat stern
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)).setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A square sail, bellied forward by the wind. */
function sailGeometry(width, height) {
  const geometry = new THREE.PlaneGeometry(width, height, 8, 6);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / width;
    const v = p.getY(i) / height;
    p.setZ(i, (1 - 4 * u * u) * (1 - 2 * v * v) * width * 0.22);
  }
  geometry.rotateY(Math.PI / 2 + BRACE); // face forward, angled so they show from the side
  geometry.computeVertexNormals();
  return geometry;
}

function model() {
  const ship = new THREE.Group();
  const timber = material(0x6b3f20, { side: THREE.DoubleSide });
  const tar = material(0x241710, { side: THREE.DoubleSide });
  const planks = material(0xb38a58);
  const trim = material(0xd9a74a);
  const canvas = material(0xf3ead2, { side: THREE.DoubleSide, emissive: 0x2e2b22 });
  const glass = material(0xffd27a, { emissive: 0x8a5a10 });

  const add = (geometry, mat, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x, y, z);
    ship.add(mesh);
    return mesh;
  };
  const box = (w, h, d, mat, x, y, z) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  const spar = (radius, length, mat, x, y, z) => add(new THREE.CylinderGeometry(radius * 0.7, radius, length, 7), mat, x, y, z);

  add(hullGeometry(-0.32, 0.28), tar);
  add(hullGeometry(0.22, 0.52), timber);
  add(hullGeometry(0.47, 0.54), trim);
  box(3.7, 0.04, 0.9, planks, -0.05, 0.42, 0);
  // Raised stern cabin with lit windows, and a smaller forecastle.
  box(1.05, 0.42, 0.82, timber, -1.62, 0.72, 0);
  box(1.12, 0.05, 0.9, trim, -1.62, 0.95, 0);
  for (const z of [-0.22, 0.02, 0.26]) box(0.03, 0.15, 0.13, glass, -2.16, 0.72, z - 0.02);
  box(0.7, 0.22, 0.6, timber, 1.45, 0.62, 0);

  const bowsprit = spar(0.035, 1.3, timber, 2.55, 0.92, 0);
  bowsprit.rotation.z = -1.15;

  for (const [x, height, span] of [[1.15, 2.7, 1.25], [-0.1, 3.3, 1.55], [-1.35, 2.4, 1.1]]) {
    spar(0.055, height, timber, x, 0.45 + height / 2, 0);
    let top = 0.45 + height - 0.15;
    for (const [w, h] of [[span * 0.62, height * 0.2], [span * 0.8, height * 0.24], [span, height * 0.28]]) {
      const yard = spar(0.022, w * 1.08, timber, x + 0.04, top, -0.02);
      yard.geometry.rotateX(Math.PI / 2).rotateY(BRACE);
      add(sailGeometry(w, h), canvas, x + 0.08, top - h / 2 - 0.02, -0.04);
      top -= h + 0.07;
    }
  }
  return bake(ship);
}

/** A red pennant at the top of the main mast that ripples in the wind. */
function pennant() {
  const geometry = new THREE.PlaneGeometry(0.75, 0.22, 12, 1).translate(-0.375, 0, 0);
  const p = geometry.attributes.position;
  const rest = Float32Array.from(p.array);
  for (let i = 0; i < p.count; i++) rest[i * 3 + 1] *= 1 + rest[i * 3] / 0.8; // taper
  const mesh = new THREE.Mesh(geometry, material(0xc8322a, { side: THREE.DoubleSide, emissive: 0x30080a }));
  mesh.position.set(-0.1, 3.85, 0);
  return {
    mesh,
    wave(seconds) {
      for (let i = 0; i < p.count; i++) {
        const x = rest[i * 3];
        p.setXYZ(i, x, rest[i * 3 + 1], Math.sin(x * 9 + seconds * 9) * -x * 0.14);
      }
      p.needsUpdate = true;
    },
  };
}

/** Foam trailing behind, bent to the circle the ship is sailing. */
function wake(time, seaLevel) {
  const segments = 90;
  const length = 9; // metres
  const positions = [];
  const uvs = [];
  const index = [];
  for (let s = 0; s <= segments; s++) {
    const back = s / segments;
    // Behind the ship means a smaller angle around the circle.
    const angle = -(LENGTH * 0.4 + back * length) / COURSE;
    const spread = 0.45 + back * 1.3;
    for (const side of [-1, 1]) {
      const radius = COURSE + side * spread;
      positions.push(Math.cos(angle) * radius, 0, -Math.sin(angle) * radius);
      uvs.push(back, side);
    }
    if (s < segments) index.push(s * 2, s * 2 + 1, s * 2 + 2, s * 2 + 1, s * 2 + 3, s * 2 + 2);
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    .setIndex(index);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { time },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `uniform float time; varying vec2 at;
        void wave(vec2 p, vec2 heading, float len, float height, inout float y) {
          float k = 6.2832 / len;
          y += sin(k * dot(normalize(heading), p) - sqrt(9.8 * k) * time * ${WAVE_PACE.toFixed(3)}) * height;
        }
        void main() {
          at = uv;
          vec4 world = modelMatrix * vec4(position, 1.0);
          float fade = 1.0;
          float lift = 0.0;
          WAVE_CALLS
          world.y = ${seaLevel.toFixed(3)} + lift + 0.06;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`.replace('WAVE_CALLS', waveCalls('world.xz', 'lift')),
      fragmentShader: `uniform float time; varying vec2 at;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
        }
        void main() {
          float edge = smoothstep(0.35, 0.8, abs(at.y)) * (1.0 - smoothstep(0.8, 1.0, abs(at.y)));
          float churn = noise(vec2(at.x * 45.0 + time * 4.0, at.y * 5.0));
          float foam = (edge + (1.0 - abs(at.y)) * 0.7 * (1.0 - at.x)) * smoothstep(0.25, 0.75, churn);
          gl_FragColor = vec4(0.94, 0.98, 1.0, foam * (1.0 - at.x) * 1.2);
        }`,
    }),
  );
  mesh.frustumCulled = false; // the shader moves it
  return mesh;
}

/** `centre` is what the ship circles. Call `update` every frame. */
export function sailingShip(time, seaLevel, centre) {
  const course = new THREE.Group(); // turning this carries the ship round
  course.position.set(centre.x, 0, centre.z);
  const ship = new THREE.Group();
  const flag = pennant();
  const body = model();
  body.add(flag.mesh);
  ship.add(body);
  ship.position.set(COURSE, seaLevel, 0);
  ship.rotation.y = Math.PI / 2; // bow (+X) along the direction of travel
  course.add(ship, wake(time, seaLevel));

  const point = new THREE.Vector3();
  const heightAt = (x, z, seconds) => {
    body.parent.localToWorld(point.set(x, 0, z));
    return waveHeight(point.x, point.z, seconds);
  };

  return {
    group: course,
    update(seconds) {
      course.rotation.y = 1.05 + (seconds * SPEED) / COURSE; // starts ahead of you
      course.updateMatrixWorld();
      // Float on the average of the water at bow, stern and both sides.
      const bow = heightAt(1.8, 0, seconds);
      const stern = heightAt(-1.8, 0, seconds);
      const port = heightAt(0, -0.6, seconds);
      const starboard = heightAt(0, 0.6, seconds);
      body.position.y = (bow + stern + port + starboard) / 4;
      body.rotation.z = Math.atan2(bow - stern, 3.6);
      body.rotation.x = Math.atan2(port - starboard, 1.2) * 0.5 + 0.05; // and heel a little
      flag.wave(seconds);
    },
  };
}
