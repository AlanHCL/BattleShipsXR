// Tropical islands: sandy beaches with surf, grass, rock, palms and gulls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Small repeatable random numbers, so the islands look the same every visit. */
function sequence(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function noise(x, z) {
  const hash = (i, j) => {
    const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const i = Math.floor(x);
  const j = Math.floor(z);
  const ease = (t) => t * t * (3 - 2 * t);
  const u = ease(x - i);
  const v = ease(z - j);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(hash(i, j), hash(i + 1, j), u),
    THREE.MathUtils.lerp(hash(i, j + 1), hash(i + 1, j + 1), u),
    v,
  );
}
const rough = (x, z) => noise(x, z) * 0.6 + noise(x * 2.3, z * 2.3) * 0.28 + noise(x * 5.1, z * 5.1) * 0.12;

/** An irregular coast and the height of the ground inside it. */
function shape(size, peak, seed) {
  const coast = (a) => size * (1 + 0.2 * Math.sin(a * 2 + seed) + 0.12 * Math.sin(a * 5 + seed * 2.7) + 0.05 * Math.sin(a * 11 + seed));
  const height = (x, z) => {
    const t = Math.hypot(x, z) / coast(Math.atan2(z, x));
    // A wide, gently shelving beach...
    let y = t > 0.55 ? THREE.MathUtils.lerp(0.34, -0.5, (t - 0.55) / 0.6) : 0.34;
    // ...rising inland to uneven hills.
    const inland = Math.max(0, 1 - (t / 0.66) ** 2);
    y += inland ** 1.4 * peak * (0.35 + 1.2 * rough(x * 0.55 + seed, z * 0.55));
    return y + (rough(x * 1.8, z * 1.8) - 0.5) * 0.14;
  };
  return { coast, height };
}

const COLOURS = {
  seabed: new THREE.Color(0x3f8f8a),
  wet: new THREE.Color(0xa98c5c),
  sand: new THREE.Color(0xf0dca6),
  grass: new THREE.Color(0x5f8f3a),
  forest: new THREE.Color(0x2f5a2a),
  rock: new THREE.Color(0x8a8175),
};

function ground({ coast, height }, peak) {
  const rings = 44;
  const segments = 96;
  const positions = [];
  const colours = [];
  const index = [];
  const colour = new THREE.Color();
  for (let r = 0; r <= rings; r++) {
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const radius = (r / rings) * coast(a) * 1.15;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      const y = height(x, z);
      positions.push(x, y, z);
      const speckle = rough(x * 3, z * 3);
      if (y < -0.08) colour.copy(COLOURS.seabed);
      else if (y < 0.1) colour.copy(COLOURS.wet);
      else if (y < 0.46 + speckle * 0.2) colour.copy(COLOURS.sand);
      else colour.copy(COLOURS.grass).lerp(COLOURS.forest, THREE.MathUtils.smoothstep(speckle, 0.35, 0.65));
      if (y > 0.34 + peak * (0.75 + speckle * 0.5)) colour.copy(COLOURS.rock);
      colour.multiplyScalar(0.9 + noise(x * 9, z * 9) * 0.2);
      colours.push(colour.r, colour.g, colour.b);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segments; s++) {
      const a = r * segments + s;
      const b = r * segments + ((s + 1) % segments);
      index.push(a, b, a + segments, b, b + segments, a + segments);
    }
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    .setIndex(index);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
}

/** Foam that rolls up the beach again and again. */
function surf({ coast }, time) {
  const segments = 128;
  const positions = [];
  const uvs = [];
  const index = [];
  for (let s = 0; s <= segments; s++) {
    const a = (s / segments) * Math.PI * 2;
    for (const [across, reach] of [[0, 0.93], [1, 1.22]]) {
      const radius = coast(a) * reach;
      positions.push(Math.cos(a) * radius, across ? 0.02 : 0.07, Math.sin(a) * radius);
      uvs.push(s / segments, across);
    }
    if (s < segments) index.push(s * 2, s * 2 + 2, s * 2 + 1, s * 2 + 1, s * 2 + 2, s * 2 + 3);
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    .setIndex(index);
  const material = new THREE.ShaderMaterial({
    uniforms: { time },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float time; varying vec2 at;
      void main() {
        float wobble = sin(at.x * 140.0 + time) * 0.06 + sin(at.x * 57.0 - time * 0.7) * 0.08;
        float roll = fract(at.y * 1.6 + time * 0.22 + wobble);
        float foam = smoothstep(0.55, 0.95, roll) * (1.0 - smoothstep(0.55, 1.0, at.y));
        foam += (1.0 - smoothstep(0.0, 0.22, at.y + wobble)) * 0.8;
        gl_FragColor = vec4(0.95, 0.98, 1.0, clamp(foam, 0.0, 0.9) * smoothstep(0.0, 0.05, at.y));
      }`,
  });
  return new THREE.Mesh(geometry, material);
}

/** One palm crown: drooping, ragged fronds merged into a single mesh. */
function crownGeometry() {
  const fronds = [];
  for (let f = 0; f < 9; f++) {
    const geometry = new THREE.PlaneGeometry(1.25, 0.36, 10, 2);
    geometry.rotateX(-Math.PI / 2);
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = p.getX(i) / 1.25 + 0.5; // 0 at the trunk, 1 at the tip
      const column = Math.round(t * 10);
      const ragged = column % 2 ? 0.55 : 1;
      const side = p.getZ(i);
      p.setXYZ(i, t * 1.25, t * 0.5 - t * t * 0.95 - Math.abs(side) * 0.35, side * Math.sin(Math.PI * Math.min(0.95, t * 0.85 + 0.1)) * ragged);
    }
    geometry.rotateZ((f % 3) * 0.16 - 0.1);
    geometry.rotateY((f / 9) * Math.PI * 2);
    fronds.push(geometry);
  }
  const merged = mergeGeometries(fronds);
  merged.computeVertexNormals();
  return merged;
}

function trunkGeometry(lean, height) {
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, -0.2, 0),
    new THREE.Vector3(lean * 0.1, height * 0.55, 0),
    new THREE.Vector3(lean, height, 0),
  );
  return new THREE.TubeGeometry(curve, 10, 0.075, 7);
}

const white = new THREE.MeshStandardMaterial({ color: 0xf6f8fa, side: THREE.DoubleSide, emissive: 0x444a50 });
const grey = new THREE.MeshStandardMaterial({ color: 0x8c99a5, side: THREE.DoubleSide });
const orange = new THREE.MeshStandardMaterial({ color: 0xf2a02c });

/**
 * Combines the still meshes directly inside `group` into one per material,
 * which is far cheaper to draw on a headset.
 */
export function bake(group) {
  const byMaterial = new Map();
  for (const mesh of [...group.children].filter((c) => c.isMesh)) {
    mesh.updateMatrix();
    const geometry = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(mesh.matrix);
    geometry.deleteAttribute('uv');
    byMaterial.set(mesh.material, [...(byMaterial.get(mesh.material) ?? []), geometry]);
    group.remove(mesh);
  }
  for (const [material, geometries] of byMaterial) group.add(new THREE.Mesh(mergeGeometries(geometries), material));
  return group;
}

/** Head, body, beak and tail, facing -Z. */
function gullBody() {
  const bird = new THREE.Group();
  const add = (geometry, material, x, y, z, parent = bird) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  add(new THREE.SphereGeometry(0.09, 10, 8), white, 0, 0, 0).scale.set(0.8, 0.75, 1.7);
  add(new THREE.SphereGeometry(0.05, 8, 6), white, 0, 0.055, -0.15);
  add(new THREE.ConeGeometry(0.017, 0.08, 6), orange, 0, 0.045, -0.225).rotation.x = -Math.PI / 2;
  add(new THREE.ConeGeometry(0.055, 0.14, 4), white, 0, 0.005, 0.19).rotation.x = Math.PI / 2;
  return bird;
}

export function gullModel() {
  const bird = bake(gullBody());
  const add = (geometry, material, parent) => parent.add(new THREE.Mesh(geometry, material));
  const panel = (points) => {
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    geometry.computeVertexNormals();
    return geometry;
  };
  // Each wing has an inner half and a swept-back, grey-tipped outer half.
  const wings = [-1, 1].map((side) => {
    const inner = new THREE.Group();
    inner.position.set(side * 0.05, 0.03, 0);
    add(panel([0, 0, -0.08, side * 0.26, 0, -0.07, 0, 0, 0.09, 0, 0, 0.09, side * 0.26, 0, -0.07, side * 0.26, 0, 0.06]), white, inner);
    const outer = new THREE.Group();
    outer.position.x = side * 0.26;
    add(panel([0, 0, -0.07, side * 0.3, 0, 0.07, 0, 0, 0.06]), grey, outer);
    inner.add(outer);
    bird.add(inner);
    return { inner, outer, side };
  });
  return { bird, wings };
}

/** `lift` raises the wings; the tips follow a little behind. */
export function flap(wings, lift, tip = lift) {
  for (const { inner, outer, side } of wings) {
    inner.rotation.z = side * lift;
    outer.rotation.z = side * tip;
  }
}

/** A gull standing on the sand with its wings folded along its sides. */
function standingGull() {
  const bird = gullBody();
  const add = (geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    bird.add(mesh);
    return mesh;
  };
  for (const side of [-1, 1]) {
    add(new THREE.SphereGeometry(0.06, 8, 6), grey, side * 0.055, 0.02, 0.05).scale.set(0.35, 0.8, 2.3);
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.13, 5), orange, side * 0.03, -0.11, 0);
  }
  return bird;
}

/**
 * Returns the island and a function that moves its palms and birds.
 * `time` is the shared clock uniform that also drives the sea.
 */
export function island({ size, peak, palms, seed }, time) {
  const random = sequence(seed * 101 + 7);
  const terrain = shape(size, peak, seed);
  const group = new THREE.Group();
  group.add(ground(terrain, peak), surf(terrain, time));
  const still = new THREE.Group();

  const bark = new THREE.MeshStandardMaterial({ color: 0x8a6238, roughness: 1, flatShading: true });
  const leaf = new THREE.MeshStandardMaterial({ color: 0x3f8f2c, side: THREE.DoubleSide, roughness: 0.8 });
  const crown = crownGeometry();
  const spot = (inner, outer) => {
    const a = random() * Math.PI * 2;
    const radius = terrain.coast(a) * (inner + random() * (outer - inner));
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    return new THREE.Vector3(x, terrain.height(x, z), z);
  };
  const crowns = Array.from({ length: palms }, () => {
    const palm = new THREE.Group();
    const height = 1.5 + random() * 1.1;
    const lean = 0.25 + random() * 0.6;
    const leaves = new THREE.Mesh(crown, leaf);
    leaves.position.set(lean, height, 0);
    palm.add(leaves);
    palm.position.copy(spot(0.25, 0.62));
    palm.rotation.y = random() * Math.PI * 2;
    group.add(palm);
    const trunk = new THREE.Mesh(trunkGeometry(lean, height), bark);
    trunk.position.copy(palm.position);
    trunk.rotation.copy(palm.rotation);
    still.add(trunk);
    return leaves;
  });

  const stone = new THREE.MeshStandardMaterial({ color: 0x77716a, roughness: 1, flatShading: true });
  for (let i = 0; i < 9; i++) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.1 + random() * 0.3, 0), stone);
    rock.position.copy(spot(0.85, 1.05));
    rock.rotation.set(random() * 3, random() * 3, random() * 3);
    rock.scale.y = 0.6;
    still.add(rock);
  }
  for (let i = 0; i < 5; i++) {
    const bird = standingGull();
    bird.position.copy(spot(0.68, 0.82));
    bird.position.y += 0.2;
    bird.rotation.y = random() * Math.PI * 2;
    bird.scale.setScalar(1.3);
    bird.updateMatrix();
    for (const part of [...bird.children]) {
      part.updateMatrix();
      part.applyMatrix4(bird.matrix);
      still.add(part);
    }
  }
  group.add(bake(still));

  return {
    group,
    update(seconds) {
      crowns.forEach((c, i) => c.rotation.set(Math.sin(seconds * 0.9 + i) * 0.04, 0, Math.sin(seconds * 1.3 + i * 2) * 0.05));
    },
  };
}
