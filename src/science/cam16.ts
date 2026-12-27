import Color from 'colorjs.io';
import type { Vec3 } from '../model';

// The fixed Color.js CAM16 environment has D65 Yw=100, Yb=20,
// LA=0.2×64/π cd/m² and average surround. Its XYZ interface uses Yw=1.
const cam16 = Color.Space.get('cam16-jmh');
const c1 = 0.007;
const c2 = 0.0228;

/** Li et al. (2017), CAM16-UCS from the J, M, h correlates. */
export function xyzToCam16Ucs(xyz: Vec3): Vec3 {
  const [j, m, h] = cam16.fromBase!(xyz);
  const hue = ((h ?? 0) * Math.PI) / 180;
  // Imaginary wide-gamut primaries can produce signed CAM responses.
  // Extend the compression by reflection for their geometry only.
  const radius = (Math.sign(m!) * Math.log1p(c2 * Math.abs(m!))) / c2;
  return [
    (1.7 * j!) / (1 + c1 * Math.abs(j!)),
    radius * Math.cos(hue),
    radius * Math.sin(hue),
  ];
}

export function cam16UcsToXyz([lightness, a, b]: Vec3): Vec3 {
  const j = lightness / (1.7 - c1 * Math.abs(lightness));
  // On the extended branch of these RGB lattices, M inherits the sign of
  // CAM16's signed sqrt(J). Restore both the signed magnitude and the hue
  // lost to the 180° rotation of a negative radius. Geometry only for J < 0.
  const sign = j < 0 ? -1 : 1;
  const m = (sign * Math.expm1(c2 * Math.hypot(a, b))) / c2;
  const h = (Math.atan2(sign * b, sign * a) * 180) / Math.PI;
  return cam16.toBase!([j, m, h]) as Vec3;
}
