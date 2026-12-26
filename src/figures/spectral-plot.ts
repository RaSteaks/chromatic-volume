import type { Vec3 } from '../model';
import { OBSERVER_1931, OBSERVER_1964 } from '../science/spectral';
import { chromaticityColor, css, INK, type Frame } from './plot';

export const LAMBDA: [number, number] = [380, 780];
// Only the display window is narrower than the observer tables. Keep their
// original 1 nm samples for both the curves and the selected wavelength.
const observerWindow = (observer: typeof OBSERVER_1931) =>
  observer.xyz.slice(
    LAMBDA[0] - observer.start,
    LAMBDA[1] - observer.start + 1,
  ) as Vec3[];
export const twoDegree = observerWindow(OBSERVER_1931);
export const tenDegree = observerWindow(OBSERVER_1964);
export const series = (values: number[], start = 380, step = 5) =>
  values.map((v, i) => [start + i * step, v] as [number, number]);
const spectralColors = twoDegree.map((xyz) => css(chromaticityColor(xyz)));

/** The colour along the x-axis encodes wavelength only. Interpolate a
 * single continuous strip to avoid double blending at fractional pixels. */
export function wavelengthGradient(ctx: CanvasRenderingContext2D, f: Frame) {
  const gradient = ctx.createLinearGradient(f.left, 0, f.left + f.width, 0);
  spectralColors.forEach((color, i) =>
    gradient.addColorStop(i / (spectralColors.length - 1), color),
  );
  return gradient;
}
export function spectrumBand(ctx: CanvasRenderingContext2D, f: Frame) {
  ctx.save();
  ctx.fillStyle = wavelengthGradient(ctx, f);
  ctx.globalAlpha = 0.8;
  ctx.fillRect(f.left, f.top + f.height + 23, f.width, 6);
  ctx.restore();
}
export const spectralPad = { left: 56, right: 20, top: 24, bottom: 54 };

export function cursor(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  lambda: number,
) {
  ctx.save();
  ctx.strokeStyle = INK.bright;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(f.sx(lambda), f.top);
  ctx.lineTo(f.sx(lambda), f.top + f.height);
  ctx.stroke();
  ctx.restore();
}
export function dot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  radius = 4.5,
) {
  ctx.fillStyle = color;
  ctx.strokeStyle = INK.canvas;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fill();
}
