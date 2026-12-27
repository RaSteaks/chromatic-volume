import type { Vec3 } from '../model';
import { invert, multiply, type Mat3 } from './linear';
import { pqDecode, pqEncode } from './transfer';

// ITU-R BT.2100-3, Table 7. The HLG opponent matrix is different.
const RGB_TO_LMS: Mat3 = [
  [1688 / 4096, 2146 / 4096, 262 / 4096],
  [683 / 4096, 2951 / 4096, 462 / 4096],
  [99 / 4096, 309 / 4096, 3688 / 4096],
];
const LMS_PQ_TO_ICTCP: Mat3 = [
  [2048 / 4096, 2048 / 4096, 0],
  [6610 / 4096, -13613 / 4096, 7003 / 4096],
  [17933 / 4096, -17390 / 4096, -543 / 4096],
];
const LMS_TO_RGB = invert(RGB_TO_LMS);
const ICTCP_TO_LMS_PQ = invert(LMS_PQ_TO_ICTCP);

/** Check display-referred linear BT.2020 in cd/m² before reporting ΔEITP. */
export function inICtCpDomain(rgbNits: Vec3): boolean {
  // Allow only round-off at the limits when converting through XYZ.
  return rgbNits.every((value) => value >= -1e-8 && value <= 10000 + 1e-8);
}

/**
 * Absolute linear BT.2020 RGB (cd/m²) → BT.2100 PQ ICtCp.
 * For gamut geometry only, reflect the PQ curve on negative cone responses.
 * This preserves out-of-gamut coordinates without silently clamping them.
 */
export function rec2020ToICtCp(rgbNits: Vec3): Vec3 {
  const lms = multiply(RGB_TO_LMS, rgbNits);
  const encoded = lms.map((v) => (v < 0 ? -pqEncode(-v) : pqEncode(v))) as Vec3;
  return multiply(LMS_PQ_TO_ICTCP, encoded);
}

/** BT.2100 PQ ICtCp → absolute linear BT.2020 RGB (cd/m²). */
export function ictcpToRec2020(ictcp: Vec3): Vec3 {
  const encoded = multiply(ICTCP_TO_LMS_PQ, ictcp);
  const lms = encoded.map((v) => (v < 0 ? -pqDecode(-v) : pqDecode(v))) as Vec3;
  return multiply(LMS_TO_RGB, lms);
}

/** ITU-R BT.2124-0, Annex 1. Both operands are PQ ICtCp, with unscaled Cₜ. */
export function deltaEITP(a: Vec3, b: Vec3): number {
  return 720 * Math.hypot(a[0] - b[0], (a[1] - b[1]) / 2, a[2] - b[2]);
}
