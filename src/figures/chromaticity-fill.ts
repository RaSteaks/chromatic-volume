import { canvasSettings, linearToDisplay } from '../display';
import { horizontalIntersections, type XY } from '../science/chromaticity';
import { multiply, xyToXYZ, type Mat3 } from '../science/linear';
import type { Frame } from './plot';

const XYZ_TO_LINEAR: Mat3 = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];
const encode = (v: number) =>
  v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
const fillCache = new Map<string, HTMLCanvasElement>();
/** Raster of displayable chromaticities inside a polygon given in plot units. */
function horseshoeFill(
  f: Frame,
  polygon: XY[],
  toXy: (p: XY) => XY,
  key: string,
  opacity = 1,
) {
  // Sample small diagrams at full CSS resolution so narrow spectral edges
  // remain continuous. Reuse this raster while probes and white points move.
  const scale = Math.min(1, 680 / Math.max(f.width, f.height));
  const w = Math.max(1, Math.round(f.width * scale)),
    h = Math.max(1, Math.round(f.height * scale));
  const cacheKey = `${key}|${w}|${h}|${f.x}|${f.y}|${opacity}`;
  let image = fillCache.get(cacheKey);
  if (!image) {
    image = document.createElement('canvas');
    image.width = w;
    image.height = h;
    // Filled in the display space, so a Display P3 canvas shows chromaticities beyond sRGB.
    const ctx = image.getContext('2d', canvasSettings)!;
    const data = ctx.createImageData(w, h, canvasSettings);
    for (let py = 0; py < h; py++) {
      const row = f.y[1] - ((py + 0.5) / h) * (f.y[1] - f.y[0]);
      // All pixels in this row cross the same edges. Keep the pixel-centre
      // comparisons in plot units, including when the view crops the locus.
      const crossings = horizontalIntersections(polygon, row).sort(
        (a, b) => a - b,
      );
      let edge = 0;
      for (let px = 0; px < w; px++) {
        const column = f.x[0] + ((px + 0.5) / w) * (f.x[1] - f.x[0]);
        while (edge < crossings.length && column >= crossings[edge]) edge++;
        if (edge === crossings.length) break;
        if (edge % 2 === 0) continue;
        const xyz = xyToXYZ(toXy([column, row]));
        const linear = linearToDisplay(multiply(XYZ_TO_LINEAR, xyz));
        const peak = Math.max(0, linear[0], linear[1], linear[2]) || 1;
        const o = (py * w + px) * 4;
        for (let c = 0; c < 3; c++) {
          data.data[o + c] = Math.round(
            encode(Math.max(0, linear[c]) / peak) * 255 * opacity +
              20 * (1 - opacity),
          );
        }
        data.data[o + 3] = 255;
      }
    }
    ctx.putImageData(data, 0, 0);
    if (fillCache.size > 12) fillCache.clear();
    fillCache.set(cacheKey, image);
  }
  return image;
}
export function drawFill(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  polygon: XY[],
  toXy: (p: XY) => XY,
  key: string,
  opacity = 1,
) {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(
    horseshoeFill(f, polygon, toXy, key, opacity),
    f.left,
    f.top,
    f.width,
    f.height,
  );
  ctx.restore();
}
