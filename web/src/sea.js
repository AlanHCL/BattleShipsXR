// The world around the table: sky with drifting clouds, a rolling ocean,
// islands, gulls and the deck you stand on. Everything is generated in code.
import * as THREE from 'three';
import { woodTexture } from './furniture.js';

const SEA_LEVEL = -3.2;
const RADIUS = 60;
const SUN = new THREE.Vector3(-0.35, 0.32, -0.88).normalize();
const DECK_CENTRE_Z = -0.65;

// Shared by the sky and the water, so reflections match what is overhead.
const COMMON = `
  uniform float time;
  uniform vec3 sun;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
  }
  float fbm(vec2 p) {
    float sum = 0.0, amp = 0.5;
    for (int i = 0; i < 4; i++) {
      sum += amp * noise(p);
      p = mat2(1.6, 1.2, -1.2, 1.6) * p;
      amp *= 0.5;
    }
    return sum;
  }
  vec3 skyColour(vec3 d) {
    float h = max(d.y, 0.0);
    vec3 colour = mix(vec3(0.74, 0.84, 0.92), vec3(0.36, 0.61, 0.89), smoothstep(0.0, 0.25, h));
    colour = mix(colour, vec3(0.11, 0.30, 0.66), smoothstep(0.2, 0.9, h));
    float s = max(dot(d, sun), 0.0);
    return colour + vec3(1.0, 0.82, 0.55) * (pow(s, 12.0) * 0.22 + pow(s, 90.0) * 0.35);
  }
`;

const shader = (vertexShader, fragmentShader, uniforms, extra) =>
  new THREE.ShaderMaterial({
    uniforms,
    vertexShader: COMMON + vertexShader,
    fragmentShader: COMMON + fragmentShader,
    ...extra,
  });

function sky(uniforms) {
  const material = shader(
    `varying vec3 direction;
     void main() {
       direction = position;
       gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
     }`,
    `varying vec3 direction;
     void main() {
       vec3 d = normalize(direction);
       vec3 colour = skyColour(d);
       // Project onto a flat cloud layer, so clouds shrink towards the horizon.
       vec2 uv = d.xz / (max(d.y, 0.0) + 0.16) * 1.3 + time * vec2(0.012, 0.005);
       float shape = fbm(uv + 0.6 * fbm(uv * 1.7 - time * 0.008));
       float cloud = smoothstep(0.47, 0.75, shape) * smoothstep(0.01, 0.12, d.y);
       float lit = clamp((shape - fbm(uv + sun.xz * 0.18)) * 3.0 + 0.55, 0.0, 1.0);
       colour = mix(colour, mix(vec3(0.62, 0.68, 0.78), vec3(1.0, 0.98, 0.94), lit), cloud * 0.95);
       float disc = smoothstep(0.9993, 0.9996, dot(d, sun));
       colour = mix(colour, vec3(1.0, 0.96, 0.85), disc * (1.0 - cloud * 0.8));
       gl_FragColor = vec4(colour, 1.0);
     }`,
    uniforms,
    { side: THREE.BackSide, depthWrite: false },
  );
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 32, 20), material);
  mesh.renderOrder = 1; // after the sea, so hidden sky pixels are skipped
  return mesh;
}

/** Rings that bunch up near the player, where the waves need the most detail. */
function oceanGeometry(rings = 90, segments = 160) {
  const positions = [];
  const index = [];
  for (let r = 0; r <= rings; r++) {
    const radius = RADIUS * (r / rings) ** 1.8;
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      positions.push(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segments; s++) {
      const a = r * segments + s;
      const b = r * segments + ((s + 1) % segments);
      index.push(a, b, a + segments, b, b + segments, a + segments);
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)).setIndex(index);
}

function ocean(uniforms) {
  const material = shader(
    `varying vec3 world;
     varying vec3 slope;
     varying float crest;
     // A Gerstner wave: points move in circles, which sharpens the crests.
     void wave(vec2 at, vec2 heading, float length, float height, inout vec3 p) {
       vec2 d = normalize(heading);
       float k = 6.2832 / length;
       float phase = k * dot(d, at) - sqrt(9.8 * k) * time * 0.7;
       p.xz += d * cos(phase) * height * 0.7;
       p.y += sin(phase) * height;
       slope.xz += d * cos(phase) * height * k;
       crest += sin(phase) * height;
     }
     void main() {
       vec3 p = position;
       slope = vec3(0.0);
       crest = 0.0;
       vec3 moved = p;
       // Flatten far away, where the mesh is too coarse to carry waves.
       float fade = 1.0 - smoothstep(16.0, 45.0, length(p.xz));
       wave(p.xz, vec2(1.0, 0.6), 11.0, 0.26 * fade, moved);
       wave(p.xz, vec2(0.3, 1.0), 6.5, 0.15 * fade, moved);
       wave(p.xz, vec2(-0.7, 0.8), 3.7, 0.08 * fade, moved);
       wave(p.xz, vec2(0.9, -0.2), 2.3, 0.045 * fade, moved);
       world = (modelMatrix * vec4(moved, 1.0)).xyz;
       gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
     }`,
    `varying vec3 world;
     varying vec3 slope;
     varying float crest;
     void main() {
       vec3 toEye = cameraPosition - world;
       float distance = length(toEye);
       vec3 view = toEye / distance;
       // Small ripples only bend the light; they fade out before they shimmer.
       float detail = 1.0 - smoothstep(6.0, 40.0, distance);
       vec2 ripple = vec2(0.0);
       vec2 p = world.xz * 1.7;
       float e = 0.15;
       for (int i = 0; i < 2; i++) {
         vec2 q = p + time * (i == 0 ? vec2(0.45, 0.25) : vec2(-0.3, 0.55));
         float n = noise(q);
         ripple += vec2(noise(q + vec2(e, 0)) - n, noise(q + vec2(0, e)) - n) / e;
         p *= 2.3;
       }
       vec3 normal = normalize(vec3(-slope.x - ripple.x * 0.16 * detail, 1.0, -slope.z - ripple.y * 0.16 * detail));
       vec3 mirrored = reflect(-view, normal);
       mirrored.y = abs(mirrored.y);
       float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(normal, view), 0.0), 5.0);
       vec3 deep = vec3(0.015, 0.16, 0.25) + vec3(0.02, 0.16, 0.16) * smoothstep(-0.2, 0.45, crest);
       vec3 colour = mix(deep, skyColour(mirrored), clamp(fresnel, 0.0, 0.85));
       colour += vec3(1.0, 0.85, 0.6) * pow(max(dot(mirrored, sun), 0.0), 180.0) * 1.4;
       // Foam only forms on the highest crests, so skip the work elsewhere.
       if (crest > 0.12) {
         float foam = smoothstep(0.27, 0.47, crest + (fbm(world.xz * 2.2 + time * 0.2) - 0.47) * 0.3);
         colour = mix(colour, vec3(0.9, 0.95, 0.97), foam * 0.75);
       }
       // Haze into the horizon.
       colour = mix(colour, skyColour(normalize(vec3(-view.x, 0.0, -view.z))), smoothstep(22.0, 58.0, distance));
       gl_FragColor = vec4(colour, 1.0);
     }`,
    uniforms,
  );
  const mesh = new THREE.Mesh(oceanGeometry(), material);
  mesh.position.y = SEA_LEVEL;
  mesh.frustumCulled = false;
  return mesh;
}

const solid = (color, extra) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, ...extra });

/** A sandy, wooded lump of rock. */
function island(size) {
  const group = new THREE.Group();
  const mound = (radius, height, color, x, y, z) => {
    const geometry = new THREE.IcosahedronGeometry(radius, 2);
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      // The same corner must move the same way in every face that shares it.
      const bump = 1 + 0.22 * Math.sin(p.getX(i) * 4.1 + p.getZ(i) * 3.3) + 0.12 * Math.sin(p.getY(i) * 7.7 + p.getX(i) * 6.2);
      p.setXYZ(i, p.getX(i) * bump, p.getY(i) * bump, p.getZ(i) * bump);
    }
    const mesh = new THREE.Mesh(geometry, solid(color));
    mesh.scale.y = height / radius;
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  mound(size, size * 0.18, 0xcdb67f, 0, 0, 0);
  mound(size * 0.7, size * 0.55, 0x55704a, 0, size * 0.05, 0);
  mound(size * 0.35, size * 0.5, 0x6d6a60, size * 0.35, size * 0.15, -size * 0.1);
  return group;
}

function gull() {
  const bird = new THREE.Group();
  const white = new THREE.MeshBasicMaterial({ color: 0xf4f7fa, side: THREE.DoubleSide });
  const wings = [-1, 1].map((side) => {
    const geometry = new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, -0.07, side * 0.42, 0, 0.03, 0, 0, 0.09], 3),
    );
    const wing = new THREE.Mesh(geometry, white);
    bird.add(wing);
    return wing;
  });
  return { bird, wings };
}

function deck() {
  const group = new THREE.Group();
  const grain = woodTexture();
  const wood = solid(0x5b3a20, { flatShading: false });
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.5, 0.16, 48), [
    wood,
    solid(0xcfc4b4, { map: grain, flatShading: false }),
    wood,
  ]);
  floor.position.set(0, -0.082, DECK_CENTRE_Z);
  group.add(floor);
  // Posts and a rope rail around the edge, and piles going down into the water.
  const post = new THREE.CylinderGeometry(0.025, 0.03, 0.5, 8);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const mesh = new THREE.Mesh(post, wood);
    mesh.position.set(Math.cos(a) * 1.54, 0.25, DECK_CENTRE_Z + Math.sin(a) * 1.54);
    group.add(mesh);
  }
  const rail = new THREE.Mesh(new THREE.TorusGeometry(1.54, 0.012, 6, 96), solid(0xbda67a));
  rail.rotation.x = Math.PI / 2;
  rail.position.set(0, 0.47, DECK_CENTRE_Z);
  group.add(rail);
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 1 - SEA_LEVEL, 10), wood);
    pile.position.set(x * 0.85, (SEA_LEVEL - 1) / 2, DECK_CENTRE_Z + z * 0.85);
    group.add(pile);
  }
  return group;
}

/** Hidden in passthrough, where the real room shows. Call `update` each frame. */
export function environment() {
  const group = new THREE.Group();
  const uniforms = { time: { value: 0 }, sun: { value: SUN } };
  group.add(ocean(uniforms), sky(uniforms), deck());

  for (const [angle, distance, size] of [[-1.95, 26, 4], [-1.1, 36, 5.5], [0.5, 30, 3], [2.7, 24, 2.5]]) {
    const land = island(size);
    land.position.set(Math.cos(angle) * distance, SEA_LEVEL, Math.sin(angle) * distance);
    group.add(land);
  }

  const gulls = Array.from({ length: 6 }, (_, i) => {
    const g = { ...gull(), radius: 5 + i * 1.7, height: 2.2 + (i % 3) * 1.1, speed: 0.12 + (i % 4) * 0.025, offset: i * 1.9 };
    group.add(g.bird);
    return g;
  });

  return {
    group,
    /** `seconds` since the page opened. */
    update(seconds) {
      uniforms.time.value = seconds;
      for (const { bird, wings, radius, height, speed, offset } of gulls) {
        const a = seconds * speed + offset;
        bird.position.set(Math.cos(a) * radius, height + Math.sin(a * 3) * 0.3, DECK_CENTRE_Z + Math.sin(a) * radius - 4);
        bird.rotation.y = -a; // nose along the direction of travel
        const flap = Math.sin(seconds * 7 + offset) * 0.5;
        wings[0].rotation.z = -flap;
        wings[1].rotation.z = flap;
      }
    },
  };
}
