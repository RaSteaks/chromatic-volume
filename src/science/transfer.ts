import type { Vec3 } from '../model';

/** BT.2408 diffuse white corresponding to Y = 1 in the relative XYZ pipeline. */
export const HDR_REFERENCE_WHITE_NITS = 203;

// SMPTE ST 2084 constants shared by the two directions of the PQ transfer.
const m1 = 2610 / 16384,
  m2 = 2523 / 32,
  c1 = 3424 / 4096,
  c2 = 2413 / 128,
  c3 = 2392 / 128;

/** SMPTE ST 2084 inverse EOTF: absolute luminance (cd/m²) → PQ signal. */
export function pqEncode(nits: number): number {
  const y = Math.max(nits, 0) / 10000;
  return ((c1 + c2 * y ** m1) / (1 + c3 * y ** m1)) ** m2;
}
/** SMPTE ST 2084 EOTF: normalized PQ signal in [0, 1] → cd/m². */
export function pqDecode(signal: number): number {
  const p = signal ** (1 / m2);
  return 10000 * (Math.max(p - c1, 0) / (c2 - c3 * p)) ** (1 / m1);
}
const a = 0.17883277,
  b = 1 - 4 * a,
  c = 0.5 - a * Math.log(4 * a);
/** ITU-R BT.2100 HLG OETF: normalized scene light E ∈ [0, 1] → signal. */
export function hlgEncode(scene: number): number {
  const e = Math.max(scene, 0);
  return e <= 1 / 12 ? Math.sqrt(3 * e) : a * Math.log(12 * e - b) + c;
}
/** Inverse OETF. Its output is scene light, before the reference display OOTF. */
export function hlgDecode(signal: number): number {
  const e = Math.max(signal, 0);
  return e <= 0.5 ? (e * e) / 3 : (Math.exp((e - c) / a) + b) / 12;
}
/** HLG scene light that produces the BT.2408 reference-white signal of 75 %. */
export const HLG_REFERENCE_WHITE = hlgDecode(0.75);

// BT.2100-3, Table 5, note 5f. Outside the production monitoring range
// the standard specifies a different relationship between peak and gamma.
export function hlgSystemGamma(peakNits: number): number {
  return peakNits >= 400 && peakNits <= 2000
    ? 1.2 + 0.42 * Math.log10(peakNits / 1000)
    : 1.2 * 1.111 ** Math.log2(peakNits / 1000);
}
const hlgLuminance = ([r, g, b]: Vec3) => 0.2627 * r + 0.678 * g + 0.0593 * b;

/** Zero-black BT.2100 HLG reference display, R′G′B′ → linear Rec.2020 cd/m². */
export function hlgEotf(signal: Vec3, peakNits = 1000): Vec3 {
  const scene = signal.map(hlgDecode) as Vec3;
  const y = hlgLuminance(scene);
  if (y === 0) return [0, 0, 0];
  // The OOTF gain is common to the three channels, preserving chromaticity.
  const gain = peakNits * y ** (hlgSystemGamma(peakNits) - 1);
  return scene.map((value) => value * gain) as Vec3;
}

/** Inverse reference EOTF from linear Rec.2020 display light in cd/m². */
export function hlgInverseEotf(nits: Vec3, peakNits = 1000): Vec3 {
  const display = nits.map((value) => Math.max(0, value) / peakNits) as Vec3;
  const y = hlgLuminance(display);
  if (y === 0) return [0, 0, 0];
  const gain = y ** (1 / hlgSystemGamma(peakNits) - 1);
  return display.map((value) => hlgEncode(value * gain)) as Vec3;
}

// Blackmagic DaVinci Wide Gamut Intermediate (DaVinci Resolve 17 white paper).
const DI = {
  A: 0.0075,
  B: 7,
  C: 0.07329248,
  M: 10.44426855,
  LIN_CUT: 0.00262409,
  LOG_CUT: 0.02740668,
};
export function davinciEncode(linear: number): number {
  return linear <= DI.LIN_CUT
    ? linear * DI.M
    : (Math.log2(linear + DI.A) + DI.B) * DI.C;
}
export function davinciDecode(signal: number): number {
  return signal <= DI.LOG_CUT
    ? signal / DI.M
    : 2 ** (signal / DI.C - DI.B) - DI.A;
}

// Academy ACEScct specification, equations 1 and 3. The toe continues
// below zero. No half-float clamp is required for floating-point analysis.
const ACES_CCT_SLOPE = 10.5402377416545;
const ACES_CCT_OFFSET = 0.0729055341958355;
export function acescctEncode(linear: number): number {
  return linear <= 0.0078125
    ? ACES_CCT_SLOPE * linear + ACES_CCT_OFFSET
    : (Math.log2(linear) + 9.72) / 17.52;
}
export function acescctDecode(signal: number): number {
  return signal <= 0.155251141552511
    ? (signal - ACES_CCT_OFFSET) / ACES_CCT_SLOPE
    : 2 ** (signal * 17.52 - 9.72);
}
