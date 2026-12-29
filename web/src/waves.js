// The swell, defined once so that the water and anything floating on it agree.

/** [heading x, heading z, length, height], all in metres. */
export const WAVES = [
  [1.0, 0.6, 11.0, 0.26],
  [0.3, 1.0, 6.5, 0.15],
  [-0.7, 0.8, 3.7, 0.08],
  [0.9, -0.2, 2.3, 0.045],
];
export const WAVE_PACE = 0.7;

/** Height of the water at a point, ignoring the slight sideways drift. */
export function waveHeight(x, z, seconds) {
  return WAVES.reduce((sum, [dx, dz, length, height]) => {
    const k = 6.2832 / length;
    const along = (dx * x + dz * z) / Math.hypot(dx, dz);
    return sum + Math.sin(k * along - Math.sqrt(9.8 * k) * seconds * WAVE_PACE) * height;
  }, 0);
}

/** GLSL calls that apply every wave; `wave` must be defined by the shader. */
export const waveCalls = (at, out) =>
  WAVES.map(
    ([dx, dz, length, height]) =>
      `wave(${at}, vec2(${dx.toFixed(3)}, ${dz.toFixed(3)}), ${length.toFixed(3)}, ${height.toFixed(3)} * fade, ${out});`,
  ).join('\n');
