import type { Vec3 } from '../model';
import { D65_XY, multiply, primariesMatrix } from './linear';

/** Synthetic D65 scene. Keep the spatial lattice fixed across screen DPI,
 * presentation and publication so all three see exactly the same waveform. */
export const patchWidth = 24;
export const frameWidth = 13 * patchWidth;
export const frameHeight = 104;
export const studioHeight = 68;
export const wedgeTop = 86;
export const grayIndex = 95 * frameWidth + frameWidth / 2;
export const patchIndex = 77 * frameWidth + frameWidth / 2;
export const testStops = Array.from({ length: 13 }, (_, i) => i - 6);
const bt2020 = primariesMatrix(
  [
    [0.708, 0.292],
    [0.17, 0.797],
    [0.131, 0.046],
  ],
  D65_XY,
);
const patches: Vec3[] = [
  [0.76, 0.014, 0.014],
  [0.94, 0.14, 0.012],
  [0.85, 0.53, 0.018],
  [0.23, 0.61, 0.045],
  [0.018, 0.49, 0.058],
  [0.021, 0.41, 0.27],
  [0.42, 0.19, 0.094],
  [0.022, 0.38, 0.58],
  [0.022, 0.16, 0.82],
  [0.011, 0.022, 0.67],
  [0.18, 0.022, 0.81],
  [0.53, 0.023, 0.54],
  [0.76, 0.019, 0.17],
];
const diffuse: Vec3[] = [
  [0.52, 0.061, 0.031],
  [0.67, 0.34, 0.072],
  [0.18, 0.18, 0.18],
  [0.026, 0.32, 0.29],
  [0.059, 0.113, 0.52],
];

export function patchColumn(index: number) {
  return Math.floor((index % frameWidth) / patchWidth);
}
export function patchType(index: number) {
  const y = Math.floor(index / frameWidth);
  if (y < studioHeight) return 'studio';
  if (y >= wedgeTop) return 'wedge';
  return patchColumn(index) === 6 ? 'probe' : 'colour';
}

// Flat patches share their XYZ identity, so the costly display transform
// needs to be evaluated once per distinct stimulus, not once per occurrence.
const colours = patches.map((rgb) => multiply(bt2020, rgb));
const wedge = testStops.map((stop) => {
  const y = 0.18 * 2 ** stop;
  return multiply(bt2020, [y, y, y]);
});
// The studio is an indexed exposure test. Bind each sphere to a hue
// ramp in steps of 1/64 EV. This keeps high-resolution spatial sampling
// affordable without rounding any camera, grade or monitor results.
function studioChart() {
  const palette = new Map<number, Vec3>();
  return Array.from({ length: frameWidth * studioHeight }, (_, i) => {
    const x = (i % frameWidth) + 0.5;
    const y = Math.floor(i / frameWidth) + 0.5;
    const center = Math.max(
      -2,
      Math.min(2, Math.round((x - frameWidth / 2) / 56)),
    );
    const u = (x - frameWidth / 2 - 56 * center) / 25;
    const v = (y - 32) / 25;
    const shadow = Math.exp(-1.8 * (u - 0.24) ** 2 - 24 * (v - 1.03) ** 2);
    const floor =
      (0.018 + 0.082 * (y / studioHeight) ** 2) * (1 - 0.94 * shadow);
    // Integrate geometric coverage in scene light at the silhouette.
    const distance = Math.sqrt(u * u + v * v);
    const coverage = Math.min(1, Math.max(0, 0.5 + 25 * (1 - distance)));
    let level = floor;
    if (coverage > 0) {
      const z = Math.sqrt(Math.max(0, 1 - distance * distance));
      const dot = -0.54 * u - 0.68 * v + 0.495 * z;
      const key = (dot + Math.sqrt(dot * dot + 0.02)) / 2;
      const rim = Math.max(0, 0.93 * u - 0.31 * v - 0.2 * z);
      const glint = Math.max(0, -0.32 * u - 0.41 * v + 0.854 * z);
      level = 0.085 + 1.6 * key + 8 * glint ** 95 + 3 * rim ** 5;
    }
    const ev = Math.round(Math.log2(level) * 64);
    const key = ev + (coverage === 0 ? 0 : 2048 * (center + 3));
    const saved = palette.get(key);
    if (saved && (coverage === 0 || coverage === 1)) return saved;
    const stimulus = 2 ** (ev / 64);
    let rgb: Vec3 = [stimulus, stimulus, stimulus];
    if (coverage > 0) {
      // A neutral highlight above the coloured diffuse base tests
      // highlight rendering well beyond scene white.
      const shoulder = stimulus - 1.62;
      const white = (shoulder + Math.sqrt(shoulder * shoulder + 0.008)) / 2;
      rgb = diffuse[center + 2].map(
        (d) =>
          (1 - coverage) * floor + coverage * ((stimulus - white) * d + white),
      ) as Vec3;
    }
    const value = multiply(bt2020, rgb);
    if (coverage === 0 || coverage === 1) palette.set(key, value);
    return value;
  });
}
const chart = studioChart();
export const testFrame = Array.from(
  { length: frameWidth * frameHeight },
  (_, i) => {
    const row = Math.floor(i / frameWidth);
    if (row < studioHeight) return chart[i];
    return (row < wedgeTop ? colours : wedge)[patchColumn(i)];
  },
);
