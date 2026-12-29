// Low-poly warship models. Each lies along X with Z pointing up off the board.
import * as THREE from 'three';

/** Classes by length; the second ship of length 3 is the submarine. */
export function kindOf(len, nth = 0) {
  if (len === 3) return nth ? 'submarine' : 'cruiser';
  return { 5: 'carrier', 4: 'battleship', 2: 'destroyer' }[len];
}

/** A hull outline with a pointed bow (+X) and blunt stern, extruded upwards. */
function hull(length, beam, height, material) {
  const l = length / 2;
  const b = beam / 2;
  const shape = new THREE.Shape()
    .moveTo(-l, -b * 0.7)
    .lineTo(-l * 0.85, -b)
    .lineTo(l * 0.45, -b)
    .quadraticCurveTo(l * 0.85, -b * 0.7, l, 0)
    .quadraticCurveTo(l * 0.85, b * 0.7, l * 0.45, b)
    .lineTo(-l * 0.85, b)
    .lineTo(-l, b * 0.7);
  return new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }), material);
}

export function shipModel(kind, len, cell, { tint, opacity = 1 } = {}) {
  const material = (color, extra) =>
    new THREE.MeshStandardMaterial({
      color: tint ?? color,
      flatShading: true,
      roughness: 0.6,
      metalness: 0.2,
      transparent: opacity < 1,
      opacity,
      ...extra,
    });
  const grey = material(0x9aa7b0);
  const light = material(0xc9d3da);
  const dark = material(0x3a434b);
  const red = material(0x8e2f25);

  const model = new THREE.Group();
  const u = cell; // every size below is in board squares
  const length = len * u * 0.94;

  const add = (mesh, x, y, z) => {
    mesh.position.set(x * u, y * u, z * u);
    model.add(mesh);
    return mesh;
  };
  const box = (w, d, h, mat, x, y, z) => add(new THREE.Mesh(new THREE.BoxGeometry(w * u, d * u, h * u), mat), x, y, z);
  const rod = (r, h, mat, x, y, z) => {
    const mesh = add(new THREE.Mesh(new THREE.CylinderGeometry(r * u, r * u, h * u, 10), mat), x, y, z);
    mesh.rotation.x = Math.PI / 2; // stand it upright
    return mesh;
  };
  const turret = (x, z, facing) => {
    rod(0.17, 0.14, light, x, 0, z);
    for (const y of [-0.06, 0.06]) {
      // Cylinders run along Y by default; turn this one to point fore or aft.
      const barrel = add(new THREE.Mesh(new THREE.CylinderGeometry(0.025 * u, 0.025 * u, 0.36 * u, 6), dark), x + facing * 0.24, y, z + 0.02);
      barrel.rotation.z = Math.PI / 2;
    }
  };
  const mast = (x, z, h) => {
    rod(0.025, h, dark, x, 0, z + h / 2);
    box(0.03, 0.3, 0.03, dark, x, 0, z + h * 0.75);
  };
  const half = (len * 0.94) / 2;

  if (kind === 'submarine') {
    const black = material(0x4a5862);
    const body = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.22 * u, length - 0.44 * u, 4, 12), black), 0, 0, 0.14);
    body.rotation.z = Math.PI / 2;
    box(0.55, 0.2, 0.3, black, 0.15, 0, 0.44);
    box(0.12, 0.55, 0.04, dark, 0.25, 0, 0.46);
    mast(0.25, 0.58, 0.32);
    for (const x of [-half + 0.12]) box(0.14, 0.62, 0.04, dark, x, 0, 0.14);
    return model;
  }

  add(hull(length, 0.66 * u, 0.1 * u, red), 0, 0, 0);
  add(hull(length, 0.68 * u, 0.18 * u, grey), 0, 0, 0.1);
  const deck = 0.28;

  if (kind === 'carrier') {
    box(len * 0.9, 0.78, 0.07, dark, -0.04, 0, deck + 0.035);
    const top = deck + 0.075;
    for (let x = -half + 0.3; x < half - 0.3; x += 0.55) box(0.3, 0.035, 0.012, light, x, -0.05, top);
    box(0.7, 0.18, 0.34, grey, -0.2, 0.3, top + 0.17);
    box(0.35, 0.16, 0.14, light, -0.15, 0.3, top + 0.4);
    mast(-0.4, top + 0.34, 0.45);
    for (const x of [-half + 0.55, -half + 1.15, half - 0.9]) {
      box(0.34, 0.07, 0.06, light, x, -0.18, top + 0.04);
      box(0.11, 0.3, 0.025, light, x - 0.02, -0.18, top + 0.05);
      box(0.06, 0.13, 0.11, grey, x - 0.15, -0.18, top + 0.09);
    }
    return model;
  }

  const big = kind === 'battleship';
  turret(half - (big ? 0.95 : len > 2 ? 0.7 : 0.5), deck + 0.07, 1);
  if (big) turret(half - 1.45, deck + 0.17, 1);
  if (len > 2) turret(-half + 0.55, deck + 0.07, -1);
  box(big ? 0.9 : 0.6, 0.44, 0.2, grey, -0.1, 0, deck + 0.1);
  box(0.34, 0.34, 0.24, light, 0.08, 0, deck + 0.32);
  box(0.08, 0.36, 0.06, dark, 0.24, 0, deck + 0.36); // bridge windows
  if (len > 2) rod(0.11, 0.3, dark, -0.32, 0, deck + 0.34);
  if (big) rod(0.09, 0.26, dark, -0.62, 0, deck + 0.3);
  mast(0.02, deck + 0.44, big ? 0.45 : 0.32);
  return model;
}
