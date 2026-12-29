// Wooden plaques and carvings for the controls, drawn on canvases.
import * as THREE from 'three';

/** A repeatable pseudo-random sequence, so redrawn text keeps the same grain. */
function sequence(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** Fills the whole canvas with grain running left to right. */
export function grain(g, width, height, base, seed = 7) {
  const random = sequence(seed);
  const shade = g.createLinearGradient(0, 0, 0, height);
  shade.addColorStop(0, base[0]);
  shade.addColorStop(1, base[1]);
  g.fillStyle = shade;
  g.fillRect(0, 0, width, height);
  for (let n = 0; n < 60; n++) {
    const y = random() * height;
    const wave = random() * height * 0.05;
    const phase = random() * 6;
    g.strokeStyle = random() < 0.7 ? `rgba(45,18,4,${0.08 + random() * 0.2})` : `rgba(255,205,140,${0.05 + random() * 0.12})`;
    g.lineWidth = 1 + random() * 4;
    g.beginPath();
    for (let x = 0; x <= width + 32; x += 32) g.lineTo(x, y + Math.sin(x / 170 + phase) * wave);
    g.stroke();
  }
}

/** A depth canvas the size of `g`'s: white is the surface, black is cut deepest. */
export function depthMap(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const d = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  return { d, texture };
}

/** Lit wood whose grooves catch the light, with enough glow to stay readable. */
export function carvedMaterial(map, depth, extra) {
  return new THREE.MeshStandardMaterial({
    map,
    bumpMap: depth,
    bumpScale: 4,
    roughness: 0.55,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.3,
    ...extra,
  });
}

/** Letters cut into the wood: shadow above, a lit lip below. */
export function carve(g, text, x, y, size, maxWidth, fill = '#2a1204', d) {
  if (d) {
    // Soft edges give the cut sloping sides.
    d.font = `700 ${size}px Georgia, 'Times New Roman', serif`;
    d.textAlign = 'center';
    d.textBaseline = 'middle';
    d.filter = `blur(${Math.max(1, size * 0.025)}px)`;
    d.fillStyle = '#000';
    d.fillText(text, x, y, maxWidth);
    d.filter = 'none';
  }
  g.font = `700 ${size}px Georgia, 'Times New Roman', serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lip = Math.max(2, size * 0.045);
  g.fillStyle = 'rgba(255,214,160,0.75)';
  g.fillText(text, x, y + lip, maxWidth);
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillText(text, x, y - lip * 0.6, maxWidth);
  g.fillStyle = fill;
  g.fillText(text, x, y, maxWidth);
}

export function canvasTexture(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { g: canvas.getContext('2d'), texture };
}

/**
 * A control carved into a band around the table's edge. `angle` is where its
 * middle sits, measured from the player's side, and `arc` is how far it wraps.
 */
export function edgeCarving(text, angle, arc, { top, radius }) {
  // Sloped outwards, clear of the table's raised rim, so it faces up at you.
  const height = 0.075;
  const upper = radius + 0.022;
  const lower = radius + 0.08;
  const aspect = (arc * lower) / Math.hypot(height, lower - upper);
  const { g, texture } = canvasTexture(Math.round(160 * aspect), 160);
  const { width } = g.canvas;
  const { d, texture: depth } = depthMap(width, 160);
  d.fillStyle = '#fff';
  d.fillRect(0, 0, width, 160);
  grain(g, width, 160, ['#8a5528', '#6b3d1a'], 11);
  // A routed groove framing a sunken panel.
  d.fillStyle = '#999';
  d.beginPath();
  d.roundRect(14, 14, width - 28, 132, 60);
  d.fill();
  d.filter = 'blur(3px)';
  d.strokeStyle = '#000';
  d.lineWidth = 11;
  d.stroke();
  d.filter = 'none';
  g.lineWidth = 9;
  for (const [offset, colour] of [[3, 'rgba(255,205,140,0.6)'], [0, '#2a1204']]) {
    g.strokeStyle = colour;
    g.beginPath();
    g.roundRect(14, 14 + offset, width - 28, 132, 60);
    g.stroke();
  }
  carve(g, text, width / 2, 82, 82, width - 110, '#2a1204', d);
  const geometry = new THREE.CylinderGeometry(upper, lower, height, 40, 1, true, angle - arc / 2, arc);
  const mesh = new THREE.Mesh(geometry, carvedMaterial(texture, depth));
  mesh.position.y = top + 0.008 - height / 2;
  // The middle of the carving, in the mesh's own coordinates.
  mesh.userData.middle = new THREE.Vector3(Math.sin(angle) * (upper + lower) / 2, 0, Math.cos(angle) * (upper + lower) / 2);
  return mesh;
}
