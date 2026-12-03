import gamuts from '../data/gamuts.json' with { type: 'json' };
import type { Vec3 } from '../model';

// Half the diagonal of a 0.001 xy rounding cell for published primaries.
export const XY_BOUNDARY_TOLERANCE = Math.SQRT1_2 * 0.001;

/** Realizable 1931 2° stimuli are nonnegative spectral mixtures. Check the
 * sampled hull in homogeneous XYZ so zero light has no arbitrary chromaticity. */
export function outsideVisibleStimulus([X, Y, Z]: Vec3): boolean {
  if (Math.min(X, Y, Z) < -1e-10) return true;
  const sum = X + Y + Z;
  if (sum <= 0) return false;
  return gamuts.spectralLocus.hullEquations.some(
    ([a, b, c]) => a * X + b * Y + c * sum > XY_BOUNDARY_TOLERANCE * sum,
  );
}
