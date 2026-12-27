import { cameraGamuts, workingGamuts } from './camera-gamuts';
import {
  cameraEncodings,
  cameraTransfers,
  decodeCamera,
  encodeCamera,
} from './camera-transfers';
import Color, { type CoordMeta, type Coords } from 'colorjs.io';
import { clamp, mixChannels, type Vec3 } from './model';
import { applyLut, type CubeLut, type Interpolation } from './lut';
import {
  acescctDecode,
  acescctEncode,
  davinciDecode,
  davinciEncode,
  HDR_REFERENCE_WHITE_NITS,
  hlgEotf,
  hlgInverseEotf,
  pqDecode,
  pqEncode,
} from './science/transfer';

export { HDR_REFERENCE_WHITE_NITS };

export const gamuts = [
  ...workingGamuts,
  { id: 'acescg', name: 'ACES AP1 · D60' },
  { id: 'srgb-linear', name: 'BT.709 / sRGB · D65' },
  { id: 'p3-linear', name: 'P3-D65' },
  { id: 'rec2020-linear', name: 'BT.2020 · D65' },
  ...cameraGamuts,
  { id: 'a98rgb-linear', name: 'Adobe RGB · D65' },
  { id: 'prophoto-linear', name: 'ProPhoto RGB · D50' },
];
export const transfers = [
  { id: 'linear', name: '线性' },
  { id: 'davinci-intermediate', name: 'DaVinci Intermediate' },
  { id: 'acescct', name: 'ACEScct' },
  { id: 'acescc', name: 'ACEScc Log' },
  { id: 'bt1886', name: 'BT.1886 EOTF（Rec.1886）' },
  { id: 'rec709', name: 'BT.709 OETF / 反函数' },
  { id: 'rec2020', name: 'BT.2020 OETF（12-bit）' },
  { id: 'pq', name: 'PQ · ST 2084 · 203 cd/m² 参考白' },
  { id: 'hlg', name: 'HLG · BT.2100 · 1000 cd/m² 显示' },
  ...cameraTransfers,
  { id: 'gamma24', name: 'Gamma 2.4' },
  { id: 'gamma22', name: 'Gamma 2.2' },
  { id: 'gamma18', name: 'Gamma 1.8' },
  { id: 'srgb', name: 'sRGB 分段曲线' },
  { id: 'prophoto', name: 'ProPhoto 原生（暗部线性段）' },
  { id: 'a98', name: 'Adobe RGB 原生（563/256）' },
] as const;
export type Transfer = (typeof transfers)[number]['id'];
export interface LutEncoding {
  gamut: string;
  gamma: Transfer | '';
  black: number;
  white: number;
}
export const filmEncodings = {
  'dwg-intermediate': {
    name: 'DaVinci Wide Gamut / Intermediate',
    gamut: 'dwg-linear',
    gamma: 'davinci-intermediate',
  },
  acescct: { name: 'ACEScct · AP1', gamut: 'acescg', gamma: 'acescct' },
  'aces2065-1': {
    name: 'ACES2065-1 · AP0',
    gamut: 'aces2065-1',
    gamma: 'linear',
  },
  ...cameraEncodings,
  'rec2100-pq': { name: 'Rec.2100 · PQ', gamut: 'rec2020-linear', gamma: 'pq' },
  'rec2100-hlg': {
    name: 'Rec.2100 · HLG',
    gamut: 'rec2020-linear',
    gamma: 'hlg',
  },
} as const satisfies Record<
  string,
  Pick<LutEncoding, 'gamut' | 'gamma'> & { name: string }
>;
export type FilmSpaceId = keyof typeof filmEncodings;

export const emptyEncoding = (): LutEncoding => ({
  gamut: '',
  gamma: '',
  black: 0,
  white: 100,
});
// HLG's reference OOTF is coupled to the BT.2020 luminance coefficients.
const validHlgPair = (encoding: LutEncoding) =>
  encoding.gamma !== 'hlg' || encoding.gamut === 'rec2020-linear';
export function encodingReady(encoding: LutEncoding): boolean {
  return (
    gamuts.some((item) => item.id === encoding.gamut) &&
    transfers.some((item) => item.id === encoding.gamma) &&
    validHlgPair(encoding) &&
    encoding.black >= 0 &&
    encoding.white > encoding.black
  );
}
function lutGamma(encoding: LutEncoding): Transfer {
  if (!encoding.gamma) throw new Error('请指定 LUT Gamma。');
  if (!validHlgPair(encoding))
    throw new Error('BT.2100 HLG 显示变换需要 Rec.2020 基色。');
  return encoding.gamma;
}
const signedPower = (value: number, power: number) =>
  Math.sign(value) * Math.abs(value) ** power;
// BT.709 uses the published rounded OETF constants. Its tiny knee discontinuity
// is retained; it is not the BT.1886 display EOTF. Negative SDR values use odd extension.
export function decodeTransfer(
  value: number,
  gamma: Transfer,
  black = 0,
  white = 100,
): number {
  const absolute = Math.abs(value),
    sign = Math.sign(value);
  switch (gamma) {
    case 'linear':
      return value;
    case 'srgb':
      return (
        sign *
        (absolute <= 0.04045
          ? absolute / 12.92
          : ((absolute + 0.055) / 1.055) ** 2.4)
      );
    case 'rec709':
      return (
        sign *
        (absolute < 1.099 * 0.018 ** 0.45 - 0.099
          ? absolute / 4.5
          : ((absolute + 0.099) / 1.099) ** (1 / 0.45))
      );
    case 'prophoto':
      return absolute < 1 / 32 ? value / 16 : signedPower(value, 1.8);
    case 'a98':
      return signedPower(value, 563 / 256);
    case 'rec2020': {
      const alpha = 1.0993,
        beta = 0.0181;
      return (
        sign *
        (absolute < alpha * beta ** 0.45 - (alpha - 1)
          ? absolute / 4.5
          : ((absolute + alpha - 1) / alpha) ** (1 / 0.45))
      );
    }
    case 'gamma18':
      return signedPower(value, 1.8);
    case 'gamma22':
      return signedPower(value, 2.2);
    case 'gamma24':
      return signedPower(value, 2.4);
    case 'davinci-intermediate':
      return davinciDecode(value);
    case 'acescct':
      return acescctDecode(value);
    case 'pq':
      // ST 2084 defines a bounded display signal. In particular a code of
      // 2 has no real-valued EOTF, even as an analytic extrapolation.
      return pqDecode(clamp(value)) / HDR_REFERENCE_WHITE_NITS;
    case 'hlg':
      // A scalar represents a neutral patch. Coloured signals use decodeChannels.
      return hlgEotf([value, value, value])[0] / HDR_REFERENCE_WHITE_NITS;
    case 'bt1886': {
      const base = black ** (1 / 2.4),
        span = white ** (1 / 2.4) - base;
      // ITU-R BT.1886 Annex 1, normalized to reference white Y=1.
      return Math.max(value * span + base, 0) ** 2.4 / white;
    }
    case 'acescc':
      if (value >= (Math.log2(65504) + 9.72) / 17.52) return 65504;
      return value < (-15 + 9.72) / 17.52
        ? (2 ** (value * 17.52 - 9.72) - 2 ** -16) * 2
        : 2 ** (value * 17.52 - 9.72);
    default:
      return decodeCamera(value, gamma);
  }
}
export function encodeTransfer(
  value: number,
  gamma: Transfer,
  black = 0,
  white = 100,
): number {
  const absolute = Math.abs(value),
    sign = Math.sign(value);
  switch (gamma) {
    case 'linear':
      return value;
    case 'srgb':
      return (
        sign *
        (absolute <= 0.0031308
          ? 12.92 * absolute
          : 1.055 * absolute ** (1 / 2.4) - 0.055)
      );
    case 'rec709':
      return (
        sign *
        (absolute < 0.018 ? 4.5 * absolute : 1.099 * absolute ** 0.45 - 0.099)
      );
    case 'prophoto':
      return absolute < 1 / 512 ? value * 16 : signedPower(value, 1 / 1.8);
    case 'a98':
      return signedPower(value, 256 / 563);
    case 'rec2020': {
      const alpha = 1.0993,
        beta = 0.0181;
      return (
        sign *
        (absolute < beta
          ? 4.5 * absolute
          : alpha * absolute ** 0.45 - (alpha - 1))
      );
    }
    case 'gamma18':
      return signedPower(value, 1 / 1.8);
    case 'gamma22':
      return signedPower(value, 1 / 2.2);
    case 'gamma24':
      return signedPower(value, 1 / 2.4);
    case 'davinci-intermediate':
      return davinciEncode(value);
    case 'acescct':
      return acescctEncode(value);
    case 'pq':
      return pqEncode(value * HDR_REFERENCE_WHITE_NITS);
    case 'hlg': {
      const nits = value * HDR_REFERENCE_WHITE_NITS;
      return hlgInverseEotf([nits, nits, nits])[0];
    }
    case 'bt1886':
      return (
        ((Math.max(value, 0) * white) ** (1 / 2.4) - black ** (1 / 2.4)) /
        (white ** (1 / 2.4) - black ** (1 / 2.4))
      );
    case 'acescc':
      return (
        (Math.log2(
          value <= 0
            ? 2 ** -16
            : value < 2 ** -15
              ? 2 ** -16 + value * 0.5
              : value,
        ) +
          9.72) /
        17.52
      );
    default:
      return encodeCamera(value, gamma);
  }
}
// Named spaces and LUTs share the same RGB transform, including HLG's OOTF.
function decodeChannels(
  rgb: Coords,
  gamma: Transfer,
  black?: number,
  white?: number,
): Vec3 {
  if (gamma === 'hlg')
    return hlgEotf(rgb.map((v) => v ?? 0) as Vec3).map(
      (v) => v / HDR_REFERENCE_WHITE_NITS,
    ) as Vec3;
  return rgb.map((value) =>
    decodeTransfer(value ?? 0, gamma, black, white),
  ) as Vec3;
}
function encodeChannels(
  linear: Coords,
  gamma: Transfer,
  black?: number,
  white?: number,
): Vec3 {
  if (gamma === 'hlg')
    return hlgInverseEotf(
      linear.map((v) => (v ?? 0) * HDR_REFERENCE_WHITE_NITS) as Vec3,
    );
  return linear.map((value) =>
    encodeTransfer(value ?? 0, gamma, black, white),
  ) as Vec3;
}
export function decodeRgb(rgb: Vec3, encoding: LutEncoding): Vec3 {
  const linear = decodeChannels(
    rgb,
    lutGamma(encoding),
    encoding.black,
    encoding.white,
  );
  return Color.Space.get(encoding.gamut).to('xyz-d65', linear) as Vec3;
}
export function encodeRgb(xyz: Vec3, encoding: LutEncoding): Vec3 {
  const gamma = lutGamma(encoding);
  const linear = Color.Space.get('xyz-d65').to(encoding.gamut, xyz) as Vec3;
  return encodeChannels(linear, gamma, encoding.black, encoding.white);
}
/** Raw table values remain available for diagnostics. Apply the transfer's
 * signal bounds only when interpreting them as light. HLG can carry positive
 * excursions through an extended LUT, unlike the absolute PQ display scale. */
export function lutDecodeInput(raw: Vec3, gamma: LutEncoding['gamma']) {
  if (gamma !== 'pq' && gamma !== 'hlg') return raw;
  const upper = gamma === 'pq' ? 1 : Infinity;
  if (raw.every((v) => v >= 0 && v <= upper)) return raw;
  return raw.map((v) => clamp(v, 0, upper)) as Vec3;
}

export function managedLut(
  xyz: Vec3,
  lut: CubeLut,
  input: LutEncoding,
  output: LutEncoding,
  strength: number,
  interpolation: Interpolation = 'trilinear',
) {
  const encodedInput = encodeRgb(xyz, input);
  const encodedOutput = applyLut(encodedInput, lut, interpolation);
  const decodeInput = lutDecodeInput(encodedOutput, output.gamma);
  const outputXyz = decodeRgb(decodeInput, output);
  // The workbench retains the full endpoint for later linear-light mixes.
  return {
    input: encodedInput,
    output: encodedOutput,
    decodeInput,
    xyz: strength === 1 ? outputXyz : mixChannels(xyz, outputXyz, strength),
    clipped: encodedInput.some(
      (v, i) => v < lut.min[i] - 1e-7 || v > lut.max[i] + 1e-7,
    ),
  };
}
// Use the same normative ACEScc curve for named-space conversions and LUTs.
// Color.js 0.7.1 switches its encoder at 2^-16 instead of 2^-15, causing a
// downward jump in the shadows. Keep its AP1 matrices/white point, replace both curves.
const acescc = Color.Space.get('acescc');
acescc.fromBase = (coords) => encodeChannels(coords, 'acescc');
acescc.toBase = (coords) => decodeChannels(coords, 'acescc');

// Explicit source/target presets. BT.1886 is paired with Rec.709 primaries here;
// it is a transfer function, not an additional set of primaries.
const presets = {
  rec709: { name: 'rec709', gamma: 'rec709', gamut: 'srgb-linear' },
  rec1886: { name: 'rec1886', gamma: 'bt1886', gamut: 'srgb-linear' },
  ...filmEncodings,
} as const;
for (const [id, { name, gamut, gamma }] of Object.entries(presets)) {
  // Linear AP0 is already registered as its own gamut.
  if (id === gamut) continue;
  const base = Color.Space.get(gamut);
  const display = gamma === 'pq' || gamma === 'hlg' || gamma === 'bt1886';
  // A 0–1 ruler is only a visual reference for a floating-point log
  // workspace. Negative shadows and high exposures remain valid data.
  const channel: CoordMeta =
    gamma === 'acescct' || gamma === 'davinci-intermediate'
      ? { refRange: [0, 1] }
      : { range: [0, 1] };
  Color.Space.register(
    new Color.Space({
      id,
      name,
      base,
      white: base.white,
      referred: display ? 'display' : 'scene',
      coords: { r: { ...channel }, g: { ...channel }, b: { ...channel } },
      toBase: (coords) => decodeChannels(coords, gamma),
      fromBase: (coords) => encodeChannels(coords, gamma),
    }),
  );
}
