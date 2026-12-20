import type { Vec3 } from '../model';
import { D65, invert, multiply, type Mat3 } from './linear';
// ZCAM (Safdar et al. 2021, Optics Express 29(4)). Constants are checked
// against Colour Science 0.4.4 in tests/figures-science.test.ts.

const B = 1.15,
  G = 0.66,
  EPSILON = 3.7035226210190005e-11;
const XYZ_TO_LMS: Mat3 = [
  [0.41478972, 0.579999, 0.014648],
  [-0.20151, 1.120649, 0.0531008],
  [-0.0166008, 0.2648, 0.6684799],
];
const LMS_P_TO_IZAZBZ: Mat3 = [
  [0, 1, 0],
  [3.524, -4.066708, 0.542708],
  [0.199076, 1.096799, -1.295875],
];
const LMS_TO_XYZ = invert(XYZ_TO_LMS);
const IZAZBZ_TO_LMS_P = invert(LMS_P_TO_IZAZBZ);
// ST 2084 constants, with the Jzazbz / ZCAM exponent m₂ = 1.7 · 2523 / 32.
const M1 = 2610 / 16384,
  M2 = (1.7 * 2523) / 32,
  C1 = 3424 / 4096,
  C2 = 2413 / 128,
  C3 = 2392 / 128;
const pqEncode = (value: number) => {
  const y = (Math.max(value, 0) / 10000) ** M1;
  return ((C1 + C2 * y) / (1 + C3 * y)) ** M2;
};
const pqDecode = (value: number) => {
  const v = Math.max(value, 0) ** (1 / M2);
  return 10000 * (Math.max(v - C1, 0) / (C2 - C3 * v)) ** (1 / M1);
};

export interface ZcamViewing {
  /** Absolute luminance of the adopted white, cd/m². */
  whiteLuminance: number;
  adaptingLuminance: number;
  backgroundLuminance: number;
  surround: { F_s: number; F: number };
}
/** SDR/HDR reference white at 203 cd/m² (BT.2408), 20 % grey surround, average. */
export const ZCAM_VIEWING: ZcamViewing = {
  whiteLuminance: 203,
  adaptingLuminance: 0.2 * 203,
  backgroundLuminance: 0.2 * 203,
  surround: { F_s: 0.69, F: 1 },
};

function coneResponses([X, Y, Z]: Vec3): Vec3 {
  return multiply(XYZ_TO_LMS, [B * X - (B - 1) * Z, G * Y - (G - 1) * X, Z]);
}
/** Jzazbz and ZCAM share this pre-PQ cone matrix. At the workbench's D65
 * reference white, adaptation and positive scaling preserve its signs. */
export function hasNegativeHdrCone(xyz: Vec3): boolean {
  return coneResponses(xyz).some((v) => v < -1e-10);
}
function izazbz(xyz: Vec3): Vec3 {
  const result = multiply(
    LMS_P_TO_IZAZBZ,
    coneResponses(xyz).map(pqEncode) as Vec3,
  );
  result[0] -= EPSILON;
  return result;
}
function izazbzToXyz(values: Vec3): Vec3 {
  const shifted: Vec3 = [values[0] + EPSILON, values[1], values[2]];
  const lms = multiply(IZAZBZ_TO_LMS_P, shifted).map(pqDecode) as Vec3;
  const [Xp, Yp, Z] = multiply(LMS_TO_XYZ, lms);
  const X = (Xp + (B - 1) * Z) / B;
  return [X, (Yp + (G - 1) * X) / G, Z];
}
// Both whites are D65. With equal adaptation degrees the two-step CAT02
// gains cancel, regardless of the positive adapting luminance or F. For
// the relative correlates J = 100 Q/Qw and C = 100 M/Qw the common F_L^0.2
// also cancels. This reduction does not apply to absolute Q or M.
function factors(
  whiteLuminance: number,
  backgroundLuminance: number,
  F_s: number,
) {
  const white = D65.map((v) => v * whiteLuminance) as Vec3;
  const F_b = Math.sqrt(backgroundLuminance / whiteLuminance);
  const I_zw = izazbz(white)[0];
  const exponent = (1.6 * F_s) / F_b ** 0.12;
  const chromaScale =
    10000 / (2700 * F_s ** 2.2 * F_b ** 0.6 * I_zw ** (exponent + 0.78));
  return {
    whiteLuminance,
    backgroundLuminance,
    F_s,
    I_zw,
    exponent,
    chromaScale,
  };
}
// Snapshot the numerical inputs. A caller can update a viewing object
// between grids, or supply a fresh object for every sample.
let cached: ReturnType<typeof factors> | undefined;
function viewingFactors(viewing: ZcamViewing) {
  const { whiteLuminance, backgroundLuminance } = viewing;
  const { F_s } = viewing.surround;
  if (
    !cached ||
    cached.whiteLuminance !== whiteLuminance ||
    cached.backgroundLuminance !== backgroundLuminance ||
    cached.F_s !== F_s
  )
    cached = factors(whiteLuminance, backgroundLuminance, F_s);
  return cached;
}
const eccentricity = (hue: number) =>
  (1.015 + Math.cos(((89.038 + hue) * Math.PI) / 180)) ** 0.068;

/** Relative XYZ (D65, white Y = 1) → ZCAM J_z, C_z, h_z. */
export function xyzToZcam(xyz: Vec3, viewing = ZCAM_VIEWING): Vec3 {
  const f = viewingFactors(viewing);
  const absolute = xyz.map((v) => v * viewing.whiteLuminance) as Vec3;
  const [I, a, b] = izazbz(absolute);
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const J = 100 * Math.sign(I) * (Math.abs(I) / f.I_zw) ** f.exponent;
  const C = f.chromaScale * eccentricity(hue) * (a * a + b * b) ** 0.37;
  return [J, C, hue];
}
/** Inverse of {@link xyzToZcam}. */
export function zcamToXyz([J, C, h]: Vec3, viewing = ZCAM_VIEWING): Vec3 {
  const f = viewingFactors(viewing);
  const hue = Number.isFinite(h) ? h : 0;
  const I = f.I_zw * Math.sign(J) * (Math.abs(J) / 100) ** (1 / f.exponent);
  const radius = (C / (f.chromaScale * eccentricity(hue))) ** (1 / 0.74);
  const angle = (hue * Math.PI) / 180;
  const absolute = izazbzToXyz([
    I,
    radius * Math.cos(angle),
    radius * Math.sin(angle),
  ]);
  return absolute.map((v) => v / viewing.whiteLuminance) as Vec3;
}
