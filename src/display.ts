import type { Vec3 } from './model';

// The colour space of every canvas and swatch on the page. Colours travel
// through the app as encoded sRGB that may exceed 0–1 ("extended sRGB"); they
// are converted to the display space and clipped only here, at the last step.
export type DisplayGamut = 'srgb' | 'p3';

const KEY = 'display-gamut';
function stored() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
function canvasSupportsP3() {
  try {
    const context = document
      .createElement('canvas')
      .getContext('2d', { colorSpace: 'display-p3' });
    return (
      context?.getContextAttributes?.().colorSpace === 'display-p3' &&
      CSS.supports('color', 'color(display-p3 1 0 0)')
    );
  } catch {
    return false;
  }
}
const browser = typeof document !== 'undefined';
/** The browser can draw Display P3 canvases and CSS colours. */
const p3Available = browser && canvasSupportsP3();
/** The screen reports a gamut of at least P3. */
const p3Screen = browser && matchMedia('(color-gamut: p3)').matches;
// An explicit output request follows the export recovery link. Automatic and
// local preferences are resolved again on the receiving device.
const requested = browser
  ? new URLSearchParams(location.search).get('display')
  : null;
export const displayOverride =
  requested === 'srgb' || requested === 'p3' ? requested : undefined;
const choice = displayOverride ?? (browser ? stored() : null);
/** Follows the screen; fixed for the lifetime of the page. */
export const displayGamut: DisplayGamut =
  p3Available && (choice === 'p3' || (choice !== 'srgb' && p3Screen))
    ? 'p3'
    : 'srgb';
export const displayName = displayGamut === 'p3' ? 'Display P3' : 'sRGB';
export const canvasSettings: CanvasRenderingContext2DSettings = {
  colorSpace: displayGamut === 'p3' ? 'display-p3' : 'srgb',
};
// sRGB and Display P3 share the D65 white point and the sRGB transfer function,
// so only the primaries differ. Use the full precision of the matrices
// derived from the published xy primaries and (0.3127, 0.3290) white.
// Rounding them to ten decimals moves P3 half codes across a quantization tie.
const TO_P3 = [
  [0.8224619687143623, 0.17753803128563775, 0],
  [0.03319419885096162, 0.9668058011490384, 0],
  [0.017082630721120033, 0.07239744066396347, 0.9105199286149165],
];
const FROM_P3 = [
  [1.2249401762805598, -0.22494017628055996, 0],
  [-0.04205695470968816, 1.042056954709688, 0],
  [-0.019637554590334432, -0.07863604555063189, 1.0982736001409663],
];
const apply = (m: number[][], v: number[]) =>
  m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
// Sign-preserving, so out-of-range values survive the round trip.
const decode = (v: number) => {
  const a = Math.abs(v);
  return (
    Math.sign(v) * (a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4)
  );
};
const encode = (v: number) => {
  const a = Math.abs(v);
  return (
    Math.sign(v) * (a <= 0.0031308 ? 12.92 * a : 1.055 * a ** (1 / 2.4) - 0.055)
  );
};
const clamp = (v: number) => Math.min(Math.max(v, 0), 1);

/** Linear sRGB → linear RGB of the display. */
export function linearToDisplay(linear: number[], gamut = displayGamut) {
  return gamut === 'p3' ? apply(TO_P3, linear) : linear;
}
/** Linear RGB of the display → linear sRGB. */
export function linearFromDisplay(linear: number[], gamut = displayGamut) {
  return gamut === 'p3' ? apply(FROM_P3, linear) : linear;
}
/** Encoded sRGB (may exceed 0–1) → encoded display coordinates, not clipped. */
export function toDisplay(srgb: Vec3, gamut = displayGamut): Vec3 {
  if (gamut === 'srgb') return srgb;
  return apply(TO_P3, srgb.map(decode)).map(encode) as Vec3;
}
/** Encoded display coordinates → encoded sRGB (may exceed 0–1). */
export function fromDisplay(coords: Vec3, gamut = displayGamut): Vec3 {
  if (gamut === 'srgb') return coords;
  return apply(FROM_P3, coords.map(decode)).map(encode) as Vec3;
}
export function inDisplay(srgb: Vec3, gamut = displayGamut, tolerance = 1e-6) {
  return toDisplay(srgb, gamut).every(
    (v) => v >= -tolerance && v <= 1 + tolerance,
  );
}
/** Per-channel clip into the display gamut, returned as encoded sRGB. */
export function clipToDisplay(srgb: Vec3, gamut = displayGamut): Vec3 {
  return fromDisplay(toDisplay(srgb, gamut).map(clamp) as Vec3, gamut);
}
/** 8-bit display channels: what is actually drawn, and a compact cache key. */
export function displayChannels(srgb: Vec3, gamut = displayGamut) {
  return toDisplay(srgb, gamut).map((v) => {
    // Inverse transforms can land a few ULPs either side of e.g. 127.5.
    // Resolve numerical ties upward in code units, only at the final 8-bit
    // boundary. Extended RGB, colour differences and gamut tests stay raw.
    const code = clamp(v) * 255;
    const lower = Math.floor(code);
    return code - lower >= 0.5 - 1e-9 ? lower + 1 : lower;
  });
}
/**
 * CSS colour for 8-bit display channels, optionally translucent. Alpha is part
 * of the colour syntax here; never append it to the returned string.
 */
export function channelsCss(
  channels: number[],
  gamut = displayGamut,
  alpha = 1,
) {
  const opacity = alpha < 1 ? ` / ${+Math.max(alpha, 0).toFixed(4)}` : '';
  if (gamut === 'p3')
    return `color(display-p3 ${channels.map((v) => +(v / 255).toFixed(4)).join(' ')}${opacity})`;
  return opacity
    ? `rgb(${channels.join(' ')}${opacity})`
    : `rgb(${channels.join(',')})`;
}
/** CSS colour for encoded sRGB, clipped to the display gamut. */
export function cssColor(srgb: Vec3, gamut = displayGamut, alpha = 1) {
  return channelsCss(displayChannels(srgb, gamut), gamut, alpha);
}
