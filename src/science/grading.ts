import { encodeTransfer, filmEncodings } from '../color-management';
import type { LabState, Vec3 } from '../model';

export type LogWorkspace = 'dwg-intermediate' | 'acescct';

// Keep the analytic functions unbounded. Only the teaching grade simulates
// a finite scene-linear handoff (half-float amplitude, without its rounding).
// Limit encoded values before exponentiation to keep extreme edits finite.
function logBounds(work: LogWorkspace) {
  const gamma = filmEncodings[work].gamma;
  return {
    low: encodeTransfer(-65504, gamma),
    high: encodeTransfer(65504, gamma),
  };
}
const bounds = {
  'dwg-intermediate': logBounds('dwg-intermediate'),
  acescct: logBounds('acescct'),
  acescg: { low: -65504, high: 65504 },
};

/** Identity by reference lets the inspector distinguish an actual limit
 * from ordinary signed out-of-gamut data. Legacy sRGB looks are unchanged. */
export function gradingSignal(raw: Vec3, space: LabState['lookSpace']) {
  if (space === 'srgb') return raw;
  const { low, high } = bounds[space];
  if (raw.every((v) => v >= low && v <= high)) return raw;
  return raw.map((v) => Math.min(high, Math.max(low, v))) as Vec3;
}
