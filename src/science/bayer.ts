import { decodeTransfer, encodeTransfer } from '../color-management';
import type { Vec3 } from '../model';

/** RGGB: each sensor site measures one linear-light channel. */
export const bayerChannel = (x: number, y: number) =>
  y % 2 === 0 ? (x % 2 === 0 ? 0 : 1) : x % 2 === 0 ? 1 : 2;

/**
 * Idealized RGGB samples from a D65 RGB test chart. The video path uses
 * BT.1886 with black 0, white 100 cd/m², then normalizes white to 1.
 * It models one channel per site, without camera spectral sensitivities.
 * The default preserves the original sRGB-domain error and PSNR.
 */
export function simulateBayer(
  source: Vec3[][],
  transfer: 'srgb' | 'bt1886' = 'srgb',
) {
  const sourceLinear = source.map((row) =>
    row.map(
      (rgb) => rgb.map((v) => decodeTransfer(v, transfer, 0, 100)) as Vec3,
    ),
  );
  const raw = sourceLinear.map((row, y) =>
    row.map((rgb, x) => rgb[bayerChannel(x, y)]),
  );
  const rebuiltLinear = demosaic(raw);
  const linearError = rebuiltLinear.map((row, y) =>
    row.map(
      (rgb, x) =>
        rgb.map((v, c) => Math.abs(v - sourceLinear[y][x][c])) as Vec3,
    ),
  );
  // Preview colours use the browser's sRGB interchange representation.
  // The two unmeasured channels in the mosaic are black for illustration.
  const mosaic = raw.map((row, y) =>
    row.map((v, x) => {
      const rgb: Vec3 = [0, 0, 0];
      rgb[bayerChannel(x, y)] = encodeTransfer(v, 'srgb');
      return rgb;
    }),
  );
  const rebuilt = rebuiltLinear.map((row) =>
    row.map((rgb) => rgb.map((v) => encodeTransfer(v, 'srgb')) as Vec3),
  );
  // Include all three components per pixel, including measured sites with
  // zero residual. Amplification and clipping affect the error image only.
  const domain = transfer === 'bt1886' ? 'linear' : 'srgb';
  const errorGain = 4;
  let mse = 0;
  const error = rebuilt.map((row, y) =>
    row.map(
      (rgb, x) =>
        rgb.map((v, c) => {
          const difference =
            domain === 'linear'
              ? linearError[y][x][c]
              : Math.abs(v - source[y][x][c]);
          mse += difference ** 2;
          const amplified = Math.min(difference * errorGain, 1);
          return domain === 'linear'
            ? encodeTransfer(amplified, 'srgb')
            : amplified;
        }) as Vec3,
    ),
  );
  mse /= source.length * source[0].length * 3;
  return {
    sourceLinear,
    raw,
    rebuiltLinear,
    linearError,
    mosaic,
    rebuilt,
    error,
    mse,
    psnr: 10 * Math.log10(1 / mse),
    domain,
    errorGain,
  };
}

/** Bilinear interpolation in linear light, retaining measured channels. */
function demosaic(raw: number[][]): Vec3[][] {
  const H = raw.length,
    W = raw[0].length;
  return raw.map((row, y) =>
    row.map((_, x) => {
      const rgb: Vec3 = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        if (bayerChannel(x, y) === c) {
          rgb[c] = raw[y][x];
          continue;
        }
        let sum = 0,
          n = 0;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) {
            const xx = x + i,
              yy = y + j;
            if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
            if (bayerChannel(xx, yy) !== c) continue;
            // Only matching CFA neighbours contribute; borders use those present.
            sum += raw[yy][xx];
            n++;
          }
        rgb[c] = n ? sum / n : 0;
      }
      return rgb;
    }),
  );
}
