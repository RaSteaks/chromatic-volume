import Color, { type CoordMeta, type Coords } from 'colorjs.io';
import './color-management';
import type { Vec3 } from './model';
import { invert, multiply, type Mat3 } from './science/linear';
import { HDR_REFERENCE_WHITE_NITS } from './science/transfer';
import { ictcpToRec2020, rec2020ToICtCp } from './science/ictcp';
import { cam16UcsToXyz, xyzToCam16Ucs } from './science/cam16';
import { rgbToYCbCr, ycbcrToRgb } from './science/ycbcr';
import { xyzToZcam, zcamToXyz } from './science/zcam';
export { DWG_TO_XYZ } from './camera-gamuts';

// Additional named spaces for the colour-volume figures. Each one is registered
// with Color.js so the existing conversion, decoding and loss checks apply.

const plain = (coords: Coords) => coords.map((v) => v ?? 0) as Vec3;
const space = (options: {
  id: string;
  name: string;
  base: string;
  coords: Record<string, CoordMeta>;
  fromBase: (coords: Vec3) => Coords;
  toBase: (coords: Vec3) => Vec3;
}) =>
  Color.Space.register(
    new Color.Space({
      ...options,
      base: Color.Space.get(options.base),
      // Color.js's constructor type omits the null hue returned by its own
      // polar models. Preserve that sentinel at runtime for achromatic samples.
      fromBase: (coords) => options.fromBase(plain(coords)) as Vec3,
      toBase: (coords) => options.toBase(plain(coords)),
    }),
  );

// The coefficients are shared. The base determines which R′G′B′ signals
// enter the matrix and how its inverse is decoded back to light.
for (const [id, name, base] of [
  ['ycbcr709', 'Y′CbCr · BT.709 OETF', 'rec709'],
  ['ycbcr-srgb', 'Y′CbCr · sRGB 编码 / BT.709 矩阵', 'srgb'],
]) {
  space({
    id,
    name,
    base,
    coords: {
      y: { range: [0, 1] },
      cb: { range: [-0.5, 0.5] },
      cr: { range: [-0.5, 0.5] },
    },
    fromBase: (rgb) => rgbToYCbCr(rgb, 'bt709'),
    toBase: (ycbcr) => ycbcrToRgb(ycbcr, 'bt709'),
  });
}

// Hexagonal projections of HSV / HSL (Smith 1978; Joblove & Greenberg 1978):
// coordinates are hue, chroma = max − min and value / lightness.
function hexHue([r, g, b]: Vec3, max: number, chroma: number): number | null {
  if (chroma <= 1e-12) return null;
  const h =
    max === r
      ? ((g - b) / chroma + 6) % 6
      : max === g
        ? (b - r) / chroma + 2
        : (r - g) / chroma + 4;
  return h * 60;
}
function hexToRgb(hue: number, chroma: number, offset: number): Vec3 {
  const h = ((((Number.isFinite(hue) ? hue : 0) % 360) + 360) % 360) / 60;
  const x = chroma * (1 - Math.abs((h % 2) - 1));
  const sector = Math.floor(h) % 6;
  const rgb: Vec3 = [
    [chroma, x, 0],
    [x, chroma, 0],
    [0, chroma, x],
    [0, x, chroma],
    [x, 0, chroma],
    [chroma, 0, x],
  ][sector] as Vec3;
  return rgb.map((v) => v + offset) as Vec3;
}
const hueCoord: CoordMeta = { refRange: [0, 360], type: 'angle' };
space({
  id: 'hsv-hexcone',
  name: 'HSV 六棱锥',
  base: 'srgb',
  coords: { h: hueCoord, c: { range: [0, 1] }, v: { range: [0, 1] } },
  fromBase: (rgb) => {
    const max = Math.max(...rgb),
      chroma = max - Math.min(...rgb);
    return [hexHue(rgb, max, chroma), chroma, max];
  },
  toBase: ([h, c, v]) => hexToRgb(h, c, v - c),
});
space({
  id: 'hsl-bicone',
  name: 'HSL 双六棱锥',
  base: 'srgb',
  coords: { h: hueCoord, c: { range: [0, 1] }, l: { range: [0, 1] } },
  fromBase: (rgb) => {
    const max = Math.max(...rgb),
      min = Math.min(...rgb);
    return [hexHue(rgb, max, max - min), max - min, (max + min) / 2];
  },
  toBase: ([h, c, l]) => hexToRgb(h, c, l - c / 2),
});

// Hunt–Pointer–Estévez cone space, normalized to D65 (the IPT matrix).
const HPE: Mat3 = [
  [0.4002, 0.7075, -0.0807],
  [-0.228, 1.15, 0.0612],
  [0, 0, 0.9184],
];
const HPE_INVERSE = invert(HPE);
space({
  id: 'lms-hpe',
  name: 'LMS · HPE',
  base: 'xyz-d65',
  coords: { l: { range: [0, 1] }, m: { range: [0, 1] }, s: { range: [0, 1] } },
  fromBase: (xyz) => multiply(HPE, xyz),
  toBase: (lms) => multiply(HPE_INVERSE, lms),
});
// IPT (Ebner & Fairchild 1998).
const IPT: Mat3 = [
  [0.4, 0.4, 0.2],
  [4.455, -4.851, 0.396],
  [0.8056, 0.3572, -1.1628],
];
const IPT_INVERSE = invert(IPT);
const signedPow = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p;
space({
  id: 'ipt',
  name: 'IPT',
  base: 'xyz-d65',
  coords: {
    i: { range: [0, 1] },
    p: { range: [-1, 1] },
    t: { range: [-1, 1] },
  },
  fromBase: (xyz) =>
    multiply(IPT, multiply(HPE, xyz).map((v) => signedPow(v, 0.43)) as Vec3),
  toBase: (ipt) =>
    multiply(
      HPE_INVERSE,
      multiply(IPT_INVERSE, ipt).map((v) => signedPow(v, 1 / 0.43)) as Vec3,
    ),
});
space({
  id: 'zcam',
  name: 'ZCAM',
  base: 'xyz-d65',
  coords: { j: { range: [0, 100] }, c: { range: [0, 60] }, h: hueCoord },
  fromBase: (xyz) => {
    const [J, C, h] = xyzToZcam(xyz);
    return [J, C, C < 1e-6 ? null : h];
  },
  toBase: (jch) => zcamToXyz(jch),
});

space({
  id: 'cam16-ucs',
  name: 'CAM16-UCS',
  base: 'xyz-d65',
  coords: {
    j: { refRange: [0, 100] },
    a: { refRange: [-50, 50] },
    b: { refRange: [-50, 50] },
  },
  fromBase: xyzToCam16Ucs,
  toBase: cam16UcsToXyz,
});

// ICtCp uses absolute cone responses. Scale only across this boundary, so
// named-space conversions use the same 203 cd/m² reference as the scopes.
space({
  id: 'ictcp-pq',
  name: 'ICtCp · BT.2100 PQ',
  base: 'rec2020-linear',
  coords: {
    i: { range: [0, 1] },
    ct: { range: [-0.5, 0.5] },
    cp: { range: [-0.5, 0.5] },
  },
  fromBase: (rgb) =>
    rec2020ToICtCp(rgb.map((v) => v * HDR_REFERENCE_WHITE_NITS) as Vec3),
  toBase: (ictcp) =>
    ictcpToRec2020(ictcp).map((v) => v / HDR_REFERENCE_WHITE_NITS) as Vec3,
});
