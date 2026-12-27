import type { Vec3 } from '../model';

// BT.709-6 §3 and BT.2020-2 Table 4 use rounded signal coefficients.
// Substituting higher-precision XYZ matrix weights changes digital codes.
const COEFFICIENTS = {
  bt709: { kr: 0.2126, kb: 0.0722 },
  bt2020: { kr: 0.2627, kb: 0.0593 },
};
export type YCbCrMatrix = keyof typeof COEFFICIENTS;

/** BT.2100-3 Table 9 rounds to nearest, ties away from zero. Resolve
 * numerical half-code ties after signal conversion and interpolation. */
export function roundVideoCode(code: number) {
  const magnitude = Math.floor(Math.abs(code) + 0.5 + 1e-12);
  return code < 0 && magnitude ? -magnitude : magnitude;
}

/** Non-linear R′G′B′ → floating-point NCL luma and signed chroma. */
export function rgbToYCbCr([r, g, b]: Vec3, matrix: YCbCrMatrix): Vec3 {
  const { kr, kb } = COEFFICIENTS[matrix];
  // Keep neutrals exactly neutral even at quantization boundaries.
  const y = g + kr * (r - g) + kb * (b - g);
  return [y, (b - y) / (2 * (1 - kb)), (r - y) / (2 * (1 - kr))];
}

/** Invert NCL without discarding excursions from chroma reconstruction. */
export function ycbcrToRgb([y, cb, cr]: Vec3, matrix: YCbCrMatrix): Vec3 {
  const { kr, kb } = COEFFICIENTS[matrix];
  const r = y + 2 * (1 - kr) * cr;
  const b = y + 2 * (1 - kb) * cb;
  return [r, (y - kr * r - kb * b) / (1 - kr - kb), b];
}
