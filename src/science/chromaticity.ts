import gamuts from '../data/gamuts.json' with { type: 'json' };
import type { Vec3 } from '../model';

// Half the diagonal of a 0.001 xy rounding cell for published primaries.
export const XY_BOUNDARY_TOLERANCE = Math.SQRT1_2 * 0.001;

/** The raw locus has small concavities. Mixtures fill its convex hull.
 * The tolerance for published primaries never licenses a negative XYZ
 * component. Homogeneous coordinates also let us test black without division. */
function stimulusRegion([X, Y, Z]: Vec3) {
  if (Math.min(X, Y, Z) < -1e-10) return 'outside';
  const sum = X + Y + Z;
  if (sum <= 0) return 'black';
  const tolerance = XY_BOUNDARY_TOLERANCE * sum;
  let near = false;
  for (const [a, b, c] of gamuts.spectralLocus.hullEquations) {
    const distance = a * X + b * Y + c * sum;
    if (distance > tolerance) return 'outside';
    if (distance >= -tolerance) near = true;
  }
  return near ? 'boundary' : 'inside';
}
export function outsideVisibleStimulus(xyz: Vec3): boolean {
  return stimulusRegion(xyz) === 'outside';
}

export type XY = [number, number];
export const locus = gamuts.spectralLocus.xy as XY[];
export const visibleBoundary = gamuts.spectralLocus.hullVertices.map(
  (i) => locus[i],
);
export function visibleRegion([x, y]: XY) {
  return stimulusRegion([x, y, 1 - x - y]);
}

// Count a vertex only on the edge extending above the scanline. This keeps
// the same even-odd boundary rule for the probe and the raster.
export function horizontalIntersections(polygon: XY[], y: number) {
  const intersections: number[] = [];
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i],
      [xj, yj] = polygon[j];
    if (yi > y !== yj > y)
      intersections.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
  }
  return intersections;
}

export function classifyChromaticity(polygon: XY[], point: XY) {
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length];
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const lengthSquared = dx * dx + dy * dy;
    const px = point[0] - a[0],
      py = point[1] - a[1];
    const t = lengthSquared
      ? Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSquared))
      : 0;
    if ((px - t * dx) ** 2 + (py - t * dy) ** 2 <= XY_BOUNDARY_TOLERANCE ** 2)
      return 'boundary';
  }
  const crossings = horizontalIntersections(polygon, point[1]);
  return crossings.filter((x) => point[0] < x).length % 2
    ? 'inside'
    : 'outside';
}

function signedArea(points: XY[]) {
  return (
    points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0) / 2
  );
}
export const area = (points: XY[]) => Math.abs(signedArea(points));

/** Compare two nondegenerate primary triangles in the same coordinate plane.
 * The denominator is always the reference triangle. Clip in that plane,
 * without limiting imaginary primaries to the visible locus or canvas. */
export function compareGamuts(selected: XY[], reference: XY[]) {
  const referenceArea = signedArea(reference);
  const orientation = Math.sign(referenceArea);
  let intersection = selected;
  // Sutherland–Hodgman: each edge keeps the interior half-plane. The signs
  // of the two endpoint distances locate a crossing without slope division.
  for (const [i, a] of reference.entries()) {
    const b = reference[(i + 1) % reference.length];
    const side = (p: XY) =>
      orientation *
      ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    const clipped: XY[] = [];
    for (const [j, p] of intersection.entries()) {
      const q = intersection[(j + 1) % intersection.length];
      const from = side(p);
      const to = side(q);
      if (from >= 0) clipped.push(p);
      if (from * to < 0) {
        const t = from / (from - to);
        clipped.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
    intersection = clipped;
  }
  return {
    ratio: area(selected) / Math.abs(referenceArea),
    coverage: Math.min(1, area(intersection) / Math.abs(referenceArea)),
  };
}
