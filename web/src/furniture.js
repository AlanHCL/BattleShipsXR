// The round wooden table the game sits on.
import * as THREE from 'three';

export const RADIUS = 0.66;
const THICKNESS = 0.045;

/** Planks with wavy grain, drawn on a canvas so there is no image to download. */
export function woodTexture() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const plank = size / 7;
  for (let i = 0; i < 7; i++) {
    g.fillStyle = `hsl(${24 + Math.random() * 6} 52% ${27 + Math.random() * 9}%)`;
    g.fillRect(0, i * plank, size, plank);
    for (let n = 0; n < 45; n++) {
      const y = i * plank + Math.random() * plank;
      const wave = Math.random() * 6;
      const phase = Math.random() * 6;
      g.strokeStyle = `rgba(${Math.random() < 0.7 ? '50,22,6' : '220,160,90'},${0.08 + Math.random() * 0.22})`;
      g.lineWidth = 1 + Math.random() * 3;
      g.beginPath();
      for (let x = 0; x <= size; x += 32) g.lineTo(x, y + Math.sin(x / 140 + phase) * wave);
      g.stroke();
    }
    g.fillStyle = 'rgba(30,12,2,0.7)';
    g.fillRect(0, i * plank, size, 3);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** `top` is the height of the surface; `stand` keeps the leg touching the floor. */
export function woodenTable(top) {
  const group = new THREE.Group();
  const grain = woodTexture();
  const wood = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...extra });
  const dark = wood(0x4a2a14);
  const add = (geometry, material, y) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    group.add(mesh);
    return mesh;
  };

  add(
    new THREE.CylinderGeometry(RADIUS, RADIUS - 0.015, THICKNESS, 64),
    [dark, wood(0xffffff, { map: grain }), dark], // edge, top, underside
    top - THICKNESS / 2,
  );
  const rim = add(new THREE.TorusGeometry(RADIUS, 0.018, 12, 96), dark, top - 0.012);
  rim.rotation.x = Math.PI / 2;
  add(new THREE.CylinderGeometry(0.2, 0.14, 0.05, 32), dark, top - THICKNESS - 0.025);

  // A turned pedestal with four feet. The pedestal is one unit tall, then scaled.
  const profile = [[0.09, 0], [0.1, 0.06], [0.055, 0.16], [0.045, 0.5], [0.085, 0.68], [0.05, 0.82], [0.08, 1]];
  const pedestal = add(
    new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 24),
    wood(0x6b3f1f, { side: THREE.DoubleSide }),
    0,
  );
  const feet = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 0.07), dark);
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    foot.position.set(Math.cos(angle) * 0.19, 0.025, -Math.sin(angle) * 0.19);
    foot.rotation.y = angle;
    feet.add(foot);
  }
  group.add(feet);

  return {
    group,
    /** `raised` is how far the table has been lifted off its usual height. */
    stand(raised) {
      feet.position.y = -raised;
      pedestal.position.y = -raised;
      pedestal.scale.y = Math.max(0.05, top - THICKNESS + raised);
    },
  };
}
