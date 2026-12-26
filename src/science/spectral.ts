import spectral from '../data/spectral.json' with { type: 'json' };
import type { Vec3 } from '../model';
import { bradford, D65, xyzToXy } from './linear';

export type Spectrum = number[];
export const WAVELENGTHS: number[] = spectral.cmf.x.map(
  (_, i) => spectral.start + i * spectral.step,
);
/** Integration weights matched to the 5 nm illuminant and reflectance grid. */
export const CMF = spectral.cmf;
// Both observers are tabulated at 1 nm from 360 to 830 nm. Read integer
// wavelengths directly to keep the matching-function plot and locus aligned.
export const OBSERVER_1931 = spectral.observer1931;
export const OBSERVER_1964 = spectral.observer1964;
export const D65_SPD: Spectrum = spectral.d65;
export const A_SPD: Spectrum = spectral.a;
export const RGB_CMF = spectral.rgbCmf;
export const CAMERAS = spectral.cameras as Record<
  string,
  { start: number; step: number; r: number[]; g: number[]; b: number[] }
>;

/** Tristimulus values of an emission spectrum (relative units). */
export function emissionToXYZ(spd: Spectrum): Vec3 {
  let X = 0,
    Y = 0,
    Z = 0;
  spd.forEach((value, i) => {
    X += value * CMF.x[i];
    Y += value * CMF.y[i];
    Z += value * CMF.z[i];
  });
  return [X, Y, Z];
}
/** Reflectance under an illuminant, normalized so the perfect diffuser has Y = 1. */
export function reflectanceToXYZ(
  reflectance: Spectrum,
  illuminant: Spectrum = D65_SPD,
): Vec3 {
  const product = reflectance.map((r, i) => r * illuminant[i]);
  const [X, Y, Z] = emissionToXYZ(product);
  const k = 1 / emissionToXYZ(illuminant)[1];
  return [X * k, Y * k, Z * k];
}
const C2 = 1.4388e-2; // CIE 15 (ITS-90), m·K
/** Spectral radiance of a Planckian radiator (c₁ cancels in chromaticity). */
export function planck(wavelengthNm: number, temperature: number): number {
  const lambda = wavelengthNm * 1e-9;
  return 1 / (lambda ** 5 * Math.expm1(C2 / (lambda * temperature)));
}
export function blackbodySpd(temperature: number, normalizeAt = 560): Spectrum {
  const reference = planck(normalizeAt, temperature);
  return WAVELENGTHS.map((w) => planck(w, temperature) / reference);
}
/** Peak per unit wavelength. The positive root of 5(1−exp(−x)) = x
 * uses the same c₂ as the curve, including the CIE rounding convention. */
export function blackbodyPeakNm(temperature: number) {
  return (C2 * 1e9) / (4.965114231744276 * temperature);
}
// The plotted SPD has a shorter wavelength span. CCT becomes especially
// sensitive to the blue tail at high temperatures, so integrate the complete
// observer here. The wavelength-only factors include the CIE 1960 u, v
// numerators and their common denominator X + 15Y + 3Z.
const planckWeights = OBSERVER_1931.xyz.map(([x, y, z], i) => {
  const nm = OBSERVER_1931.start + OBSERVER_1931.step * i;
  const scale = (560 / nm) ** 5;
  return [
    C2 / (nm * 1e-3), // k·m = c₂/(λ·T), with λ in nm and m = 10⁶/T.
    4 * x * scale,
    6 * y * scale,
    (x + 15 * y + 3 * z) * scale,
  ];
});
/** Position and tangent with respect to reciprocal temperature (MK⁻¹).
 * For w = 1/expm1(k·m), dw/dm = −k·w·(1+w). Differentiating the same
 * integral avoids tilting the isotherms with a one-sided temperature step. */
function planckUv(mired: number) {
  let U = 0,
    V = 0,
    D = 0;
  let dU = 0,
    dV = 0,
    dD = 0;
  for (const [k, a, b, c] of planckWeights) {
    const w = 1 / Math.expm1(k * mired);
    const dw = -k * w * (1 + w);
    U += a * w;
    V += b * w;
    D += c * w;
    dU += a * dw;
    dV += b * dw;
    dD += c * dw;
  }
  const u = U / D;
  const v = V / D;
  return { mired, u, v, du: (dU - u * dD) / D, dv: (dV - v * dD) / D };
}
export function blackbodyXy(temperature: number): [number, number] {
  const p = planckUv(1e6 / temperature);
  return uvToXy([p.u, p.v]);
}
let planckian: [number, number][] | undefined;
/** A common drawing path for the two diagrams. Numerical readings always
 * integrate the requested temperature, independently of these vertices. */
export const planckianLocus = () =>
  (planckian ??= Array.from({ length: 120 }, (_, i) =>
    blackbodyXy(1000 * 100 ** (i / 119)),
  ));
/** CIE daylight locus, 4000 K – 25000 K. */
export function daylightXy(temperature: number): [number, number] {
  const t = temperature;
  const x =
    t <= 7000
      ? -4.607e9 / t ** 3 + 2.9678e6 / t ** 2 + 0.09911e3 / t + 0.244063
      : -2.0064e9 / t ** 3 + 1.9018e6 / t ** 2 + 0.24748e3 / t + 0.23704;
  return [x, -3 * x * x + 2.87 * x - 0.275];
}
export function xyToUv([x, y]: [number, number]): [number, number] {
  const d = -2 * x + 12 * y + 3;
  return [(4 * x) / d, (6 * y) / d];
}
export function uvToXy([u, v]: [number, number]): [number, number] {
  const d = 2 * u - 8 * v + 4;
  return [(3 * u) / d, (2 * v) / d];
}
/** CIE 1976 u′v′. */
export function uvPrimeToXy([u, v]: [number, number]): [number, number] {
  const d = 6 * u - 16 * v + 12;
  return [(9 * u) / d, (4 * v) / d];
}
/** CIE 1976 u′v′. */
export function xyToUvPrime(xy: [number, number]): [number, number] {
  const [u, v] = xyToUv(xy);
  return [u, 1.5 * v];
}
/** CIE 1976 chromaticity distance. Unlike signed Duv, both points are
 * specified by the caller and neither needs to lie on the Planckian locus. */
export function chromaticityDistance(a: [number, number], b: [number, number]) {
  const p = xyToUvPrime(a);
  const q = xyToUvPrime(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
}
/** Iso-temperature line through the Planckian locus, ±Duv in CIE 1960 uv. */
export function isotherm(
  temperature: number,
  duv = 0.05,
): [[number, number], [number, number]] {
  const p = planckUv(1e6 / temperature);
  const scale = duv / Math.hypot(p.du, p.dv);
  return [
    uvToXy([p.u - p.dv * scale, p.v + p.du * scale]),
    uvToXy([p.u + p.dv * scale, p.v - p.du * scale]),
  ];
}
export const spectralLocus = (
  cmf: { x: number[]; y: number[]; z: number[] } = CMF,
): [number, number][] =>
  WAVELENGTHS.map((_, i) => xyzToXy([cmf.x[i], cmf.y[i], cmf.z[i]]));

// Planckian locus in CIE 1960 uv, tabulated by mired (10–1000 MK⁻¹, 1000–100000 K).
type LocusPoint = ReturnType<typeof planckUv>;
let planckTable: LocusPoint[] | undefined;
const MIRED_STEP = 5;
/**
 * Correlated colour temperature and Duv: the nearest point of the Planckian
 * locus in CIE 1960 uv. At the minimum the residual is normal to the locus.
 * Solving for the zero tangential component avoids subtracting two nearly
 * equal distances for off-locus stimuli, especially near 100000 K.
 * Returns null when the nearest point lies outside 1000–100000 K.
 */
export function cctDuv(
  xy: [number, number],
): { cct: number; duv: number } | null {
  const [u, v] = xyToUv(xy);
  if (!Number.isFinite(u) || !Number.isFinite(v)) return null;
  planckTable ??= Array.from({ length: (1000 - 10) / MIRED_STEP + 1 }, (_, i) =>
    planckUv(10 + i * MIRED_STEP),
  );
  let minimum = Infinity;
  let best = 0;
  for (let i = 0; i < planckTable.length; i++) {
    const p = planckTable[i];
    const squared = (u - p.u) ** 2 + (v - p.v) ** 2;
    if (squared < minimum) {
      minimum = squared;
      best = i;
    }
  }
  const tangent = (p: LocusPoint) =>
    ((p.u - u) * p.du + (p.v - v) * p.dv) / (p.du ** 2 + p.dv ** 2);
  let lo = planckTable[Math.max(0, best - 1)];
  let hi = planckTable[Math.min(planckTable.length - 1, best + 1)];
  let left = tangent(lo);
  let right = tangent(hi);
  // A minimum beyond either endpoint must not be reported as the endpoint.
  // The tolerance is in mired (0.0002 K at the hot end).
  if (left > 2e-8 || right < -2e-8) return null;
  let p = planckTable[best];
  // Bracketed secants normally converge in 2–4 integrations. Fall back
  // to bisection for poorly conditioned, distant chromaticities.
  for (let i = 0; i < 40; i++) {
    const error = tangent(p);
    if (Math.abs(error) <= 1e-10) break;
    if (error > 0) {
      hi = p;
      right = error;
    } else {
      lo = p;
      left = error;
    }
    if (hi === lo) break;
    const fraction = i < 8 ? left / (left - right) : 0.5;
    p = planckUv(lo.mired + fraction * (hi.mired - lo.mired));
  }
  const sign = Math.sign(p.du * (v - p.v) - p.dv * (u - p.u));
  return { cct: 1e6 / p.mired, duv: sign * Math.hypot(u - p.u, v - p.v) };
}

const equalEnergy = WAVELENGTHS.map(() => 1);
const sampledWhiteE = reflectanceToXYZ(equalEnergy, equalEnergy);

/**
 * MacAdam limits: slices of the Rösch–MacAdam optimal colour solid at constant
 * luminance under the equal-energy illuminant. For each start wavelength the
 * (wrapping) band of full reflectance grows until it reaches Y; the last bin is
 * filled fractionally. XYZ is adapted from E to D65 (Bradford).
 */
export function macAdamLimit(luminance: number): Vec3[] {
  const n = WAVELENGTHS.length;
  const total = CMF.y.reduce((a, b) => a + b, 0);
  const target = luminance * total;
  const ring: Vec3[] = [];
  for (let start = 0; start < n; start++) {
    let X = 0,
      Y = 0,
      Z = 0;
    for (let k = 0; k < n; k++) {
      const i = (start + k) % n;
      const remaining = target - Y;
      const fraction = CMF.y[i] > 0 ? Math.min(1, remaining / CMF.y[i]) : 1;
      X += CMF.x[i] * fraction;
      Y += CMF.y[i] * fraction;
      Z += CMF.z[i] * fraction;
      if (Y >= target - 1e-12) break;
    }
    ring.push(bradford([X / total, Y / total, Z / total], sampledWhiteE, D65));
  }
  return ring;
}
/** MacAdam limits at CIELAB L* = 10, 20, …, 90. */
export function optimalColourRings(): Vec3[][] {
  return [10, 20, 30, 40, 50, 60, 70, 80, 90].map((L) =>
    macAdamLimit(((L + 16) / 116) ** 3),
  );
}
/** XYZ of a rectangular reflectance [start, end] nm under illuminant E (Y_white = 1). */
export function pulseXYZ(start: number, end: number): Vec3 {
  const pulse = WAVELENGTHS.map((w) => (w >= start && w <= end ? 1 : 0));
  return reflectanceToXYZ(
    pulse,
    WAVELENGTHS.map(() => 1),
  );
}

/**
 * A metameric pair under D65: base + a "metameric black" (the part of a
 * perturbation orthogonal to the D65-weighted colour matching functions).
 */
export function metamericPair(): { first: Spectrum; second: Spectrum } {
  const base = WAVELENGTHS.map(
    (w) =>
      0.42 +
      0.18 * Math.exp(-(((w - 470) / 45) ** 2)) +
      0.14 * Math.exp(-(((w - 610) / 50) ** 2)),
  );
  const perturbation = WAVELENGTHS.map((w) =>
    Math.sin(((w - 380) / 400) * Math.PI * 5),
  );
  const weights = [CMF.x, CMF.y, CMF.z].map((cmf) =>
    cmf.map((value, i) => value * D65_SPD[i]),
  );
  // Project out span(weights): p − W (WᵀW)⁻¹ Wᵀ p.
  const gram = weights.map((a) =>
    weights.map((b) => a.reduce((sum, v, i) => sum + v * b[i], 0)),
  );
  const rhs = weights.map((w) =>
    w.reduce((sum, v, i) => sum + v * perturbation[i], 0),
  );
  const coefficients = solve3(gram, rhs);
  const black = perturbation.map(
    (p, i) =>
      p - weights.reduce((sum, w, k) => sum + w[i] * coefficients[k], 0),
  );
  const peak = Math.max(...black.map(Math.abs));
  const scale = (0.36 / peak) * 0.95;
  return {
    first: base,
    second: base.map((value, i) => value + black[i] * scale),
  };
}
function solve3(m: number[][], b: number[]): number[] {
  const a = m.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < 3; c++) {
    let pivot = c;
    for (let r = c + 1; r < 3; r++)
      if (Math.abs(a[r][c]) > Math.abs(a[pivot][c])) pivot = r;
    [a[c], a[pivot]] = [a[pivot], a[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = a[r][c] / a[c][c];
      for (let k = c; k < 4; k++) a[r][k] -= f * a[c][k];
    }
  }
  return a.map((row, i) => row[3] / row[i]);
}
