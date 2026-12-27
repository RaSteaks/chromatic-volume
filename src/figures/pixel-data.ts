import { decodeTransfer, encodeTransfer } from '../color-management';
import {
  displayChannels,
  displayGamut,
  inDisplay,
  linearFromDisplay,
  type DisplayGamut,
} from '../display';
import type { Vec3 } from '../model';
import { bayerChannel, simulateBayer } from '../science/bayer';
import { D65_XY, primariesMatrix } from '../science/linear';
import { rgbToYCbCr, ycbcrToRgb } from '../science/ycbcr';
import { codeLimits, codeValue, type CodeRange } from './plot';

export type Image = Vec3[][];
const clip = (v: number) => Math.min(Math.max(v, 0), 1);

/** Synthetic edges, fine lines and a ramp. Each experiment specifies its encoding. */
function testImage(width: number, height: number): Image {
  return Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const u = x / (width - 1),
        v = y / (height - 1);
      let rgb: Vec3 = [0.12 + 0.25 * u, 0.16 + 0.1 * v, 0.55 - 0.2 * u];
      const dx = x - width * 0.3,
        dy = y - height * 0.45;
      if (dx * dx + dy * dy < (height * 0.3) ** 2) rgb = [0.92, 0.12, 0.1];
      if (
        x > width * 0.55 &&
        x < width * 0.8 &&
        y > height * 0.12 &&
        y < height * 0.52
      )
        rgb = [0.12, 0.75, 0.25];
      if (Math.abs(y - (height * 0.75 - (x - width * 0.5) * 0.35)) < 0.8)
        rgb = [0.98, 0.9, 0.15];
      if (x > width * 0.6 && y > height * 0.62)
        rgb = x % 2 === 0 ? [0.95, 0.95, 0.95] : [0.08, 0.08, 0.1];
      return rgb;
    }),
  );
}

// Rec.709 D65 primaries determine physical Y after the display EOTF.
// The rounded BT.709 luma weights are used only in the non-linear matrix.
const weights = primariesMatrix(
  [
    [0.64, 0.33],
    [0.3, 0.6],
    [0.15, 0.06],
  ],
  D65_XY,
)[1];
const white = 100;
const linear709 = (v: number) => decodeTransfer(v, 'bt1886', 0, white);
const srgb = (linear: number) => encodeTransfer(linear, 'srgb');
const nits = (linear: number[]) =>
  white *
  (weights[0] * linear[0] + weights[1] * linear[1] + weights[2] * linear[2]);

/** Decode the video master first. Only the browser preview uses sRGB encoding
 * as its interchange representation, including on Display P3 canvases. */
function previewSignal(rgb: Vec3, gamut: DisplayGamut) {
  const linear = rgb.map(linear709);
  const preview = linear.map(srgb) as Vec3;
  const channels = displayChannels(preview, gamut);
  const displayLinear = channels.map((code) =>
    decodeTransfer(code / 255, 'srgb'),
  );
  return {
    y: nits(linear),
    preview,
    channels,
    displayClipped: !inDisplay(preview, gamut),
    // Compare digital colours on the same reference-white scale. This
    // cannot measure the viewer's physical display luminance.
    canvasY: nits(linearFromDisplay(displayLinear, gamut)),
  };
}

export const schemes = [
  { id: '444', name: '4:4:4', block: [1, 1], rate: 3 },
  { id: '422', name: '4:2:2', block: [2, 1], rate: 2 },
  { id: '420', name: '4:2:0', block: [2, 2], rate: 1.5 },
] as const;
type Scheme = (typeof schemes)[number];

/** A floating-point 24 × 16 master. The block centre represents each
 * pair of averaged chroma samples, reconstructed by nearest neighbour. */
export function chromaExperiment(scheme: Scheme, gamut = displayGamut) {
  const [bw, bh] = scheme.block;
  const source = testImage(24, 16);
  const ycc = source.map((row) => row.map((rgb) => rgbToYCbCr(rgb, 'bt709')));
  const blocks = Array.from({ length: source.length / bh }, (_, y) =>
    Array.from({ length: source[0].length / bw }, (_, x) => {
      let cb = 0,
        cr = 0;
      for (let j = 0; j < bh; j++)
        for (let i = 0; i < bw; i++) {
          const p = ycc[y * bh + j][x * bw + i];
          cb += p[1];
          cr += p[2];
        }
      return [cb / (bw * bh), cr / (bw * bh)] as [number, number];
    }),
  );
  const pixels = source.map((row, y) =>
    row.map((rgb, x) => {
      const stored = ycc[y][x];
      const pair = blocks[Math.floor(y / bh)][Math.floor(x / bw)];
      const reconstructed = ycbcrToRgb([stored[0], ...pair], 'bt709');
      const clipped = reconstructed.some((v) => v < -1e-10 || v > 1 + 1e-10);
      const signal = reconstructed.map(clip) as Vec3;
      const before = previewSignal(rgb, gamut);
      const after = previewSignal(signal, gamut);
      const luma = rgbToYCbCr(signal, 'bt709')[0];
      const gray = srgb(linear709(stored[0]));
      const chroma = ycbcrToRgb([0.6, ...pair], 'bt709').map((v) =>
        srgb(linear709(clip(v))),
      ) as Vec3;
      return {
        rgb,
        stored,
        pair,
        reconstructed,
        clipped,
        signal,
        before,
        after,
        luma,
        error: Math.abs(after.y - before.y),
        lumaPreview: [gray, gray, gray] as Vec3,
        chromaPreview: chroma,
      };
    }),
  );
  const samples = pixels.flat();
  const total = samples.length;
  const stats = {
    total,
    clipped: samples.filter((p) => p.clipped).length,
    maxLumaChange: Math.max(
      ...samples.map((p) => Math.abs(p.luma - p.stored[0])),
    ),
    worst: Math.max(...samples.map((p) => p.error)),
    mean: samples.reduce((sum, p) => sum + p.error, 0) / total,
    aboveOneNit: samples.filter((p) => p.error > 1).length,
    displayClipped: samples.filter((p) => p.after.displayClipped).length,
    previewError: Math.max(
      ...samples.map((p) => Math.abs(p.after.canvasY - p.after.y)),
    ),
  };
  return {
    scheme,
    gamut,
    stats,
    pixels,
    source: pixels.map((row) => row.map((p) => p.before.preview)),
    rebuilt: pixels.map((row) => row.map((p) => p.after.preview)),
    luma: pixels.map((row) => row.map((p) => p.lumaPreview)),
    chroma: pixels.map((row) => row.map((p) => p.chromaPreview)),
  };
}

export function chromaRows(data: ReturnType<typeof chromaExperiment>) {
  const [bw, bh] = data.scheme.block;
  return data.pixels.flatMap((row, y) =>
    row.map((p, x) => ({
      x,
      y,
      scheme: data.scheme.name,
      master: 'BT.709 D65',
      eotf: 'BT.1886',
      black_cd_m2: 0,
      white_cd_m2: white,
      r_prime: p.rgb[0],
      g_prime: p.rgb[1],
      b_prime: p.rgb[2],
      stored_y_prime: p.stored[0],
      source_cb: p.stored[1],
      source_cr: p.stored[2],
      block_x: Math.floor(x / bw),
      block_y: Math.floor(y / bh),
      stored_cb: p.pair[0],
      stored_cr: p.pair[1],
      raw_r_prime: p.reconstructed[0],
      raw_g_prime: p.reconstructed[1],
      raw_b_prime: p.reconstructed[2],
      clipped: p.clipped,
      rebuilt_r_prime: p.signal[0],
      rebuilt_g_prime: p.signal[1],
      rebuilt_b_prime: p.signal[2],
      rebuilt_y_prime: p.luma,
      source_y_cd_m2: p.before.y,
      rebuilt_y_cd_m2: p.after.y,
      abs_error_y_cd_m2: p.error,
      preview_gamut: data.gamut,
      preview_clipped: p.after.displayClipped,
      preview_r_8bit: p.after.channels[0],
      preview_g_8bit: p.after.channels[1],
      preview_b_8bit: p.after.channels[2],
      preview_y_cd_m2_at_reference_white: p.after.canvasY,
    })),
  );
}

export interface RampSettings {
  range: [number, number];
  codeRange: CodeRange;
  stretch: boolean;
}

/** Keep source codes, spatial sampling, optional contrast and the browser's
 * 8-bit quantization separate. One sample corresponds to one backing pixel. */
export function grayRamp(
  settings: RampSettings,
  bits: 8 | 10,
  width: number,
  gamut = displayGamut,
) {
  const [start, end] = settings.range;
  const [black, peak] = codeLimits(bits, settings.codeRange);
  const code = (v: number) => codeValue(v, bits, settings.codeRange);
  const signal = (cv: number) => (cv - black) / (peak - black);
  const stretch = settings.stretch && (start !== 0 || end !== 1);
  const samples = Array.from({ length: width }, (_, i) => {
    const input = start + ((end - start) * i) / Math.max(1, width - 1);
    const sourceCode = code(input);
    const v = signal(sourceCode);
    const displaySignal = stretch ? clip((v - start) / (end - start)) : v;
    const light = linear709(displaySignal);
    const gray = srgb(light);
    const channels = displayChannels([gray, gray, gray], gamut);
    return {
      input,
      sourceCode,
      v,
      displaySignal,
      channels,
      sourceY: white * linear709(v),
      previewY: white * light,
      canvasY: white * decodeTransfer(channels[0] / 255, 'srgb'),
    };
  });
  // Exact half-code transitions give vertical risers even for short windows.
  // Both traces stay in video signal units, before display contrast and EOTF.
  const stop = start + 0.08 * (end - start);
  const points: [number, number][] = [[start, signal(code(start))]];
  for (let c = code(start) + 1; c <= code(stop); c++) {
    const threshold = signal(c - 0.5);
    points.push([threshold, signal(c - 1)], [threshold, signal(c)]);
  }
  points.push([stop, signal(code(stop))]);
  return {
    bits,
    gamut,
    stretch,
    samples,
    points,
    codeRange: settings.codeRange,
    lo: code(start),
    hi: code(end),
    signalLevels: code(end) - code(start) + 1,
    sampledLevels: new Set(samples.map((p) => p.sourceCode)).size,
    drawnLevels: new Set(samples.map((p) => p.channels[0])).size,
  };
}

export function rampRows(ramps: ReturnType<typeof grayRamp>[]) {
  return ramps.flatMap((r) =>
    r.samples.map((p, x) => ({
      x,
      width_px: r.samples.length,
      master: 'BT.709 D65',
      eotf: 'BT.1886',
      black_cd_m2: 0,
      white_cd_m2: white,
      bits: r.bits,
      range: r.codeRange,
      input: p.input,
      source_code: p.sourceCode,
      quantized_signal: p.v,
      quantized_y_cd_m2: p.sourceY,
      stretch: r.stretch,
      preview_signal: p.displaySignal,
      preview_y_cd_m2_at_reference_white: p.previewY,
      preview_gamut: r.gamut,
      canvas_8bit: p.channels[0],
      canvas_y_cd_m2_at_reference_white: p.canvasY,
      source_levels: r.signalLevels,
      sampled_levels: r.sampledLevels,
      canvas_levels: r.drawnLevels,
    })),
  );
}

/** The same chart as the subsampling experiment, at the CFA grid size.
 * Only the four preview images use browser interchange coordinates. */
export function bayerExperiment() {
  const signal = testImage(28, 18);
  const simulation = simulateBayer(signal, 'bt1886');
  const images = {
    source: simulation.sourceLinear.map((row) =>
      row.map((rgb) => rgb.map(srgb) as Vec3),
    ),
    mosaic: simulation.mosaic,
    demosaic: simulation.rebuilt,
    error: simulation.error,
  };
  const amplifiedClips = simulation.linearError
    .flat(2)
    .filter((v) => v * simulation.errorGain > 1).length;
  return { signal, simulation, images, amplifiedClips };
}

export type BayerStage = keyof ReturnType<typeof bayerExperiment>['images'];

export function bayerRows(
  data: ReturnType<typeof bayerExperiment>,
  stage: BayerStage,
  selected: number,
  gamut = displayGamut,
) {
  const sim = data.simulation;
  return data.signal.flatMap((row, y) =>
    row.map((rgb, x) => {
      const source = sim.sourceLinear[y][x];
      const rebuilt = sim.rebuiltLinear[y][x];
      const residual = sim.linearError[y][x];
      const preview = data.images[stage][y][x];
      const channels = displayChannels(preview, gamut);
      return {
        x,
        y,
        selected: y * row.length + x === selected,
        stage,
        master: 'BT.709 D65',
        eotf: 'BT.1886',
        black_cd_m2: 0,
        white_cd_m2: white,
        r_prime: rgb[0],
        g_prime: rgb[1],
        b_prime: rgb[2],
        pattern: 'RGGB',
        cfa_channel: 'RGB'[bayerChannel(x, y)],
        cfa_linear: sim.raw[y][x],
        source_linear_r: source[0],
        source_linear_g: source[1],
        source_linear_b: source[2],
        rebuilt_linear_r: rebuilt[0],
        rebuilt_linear_g: rebuilt[1],
        rebuilt_linear_b: rebuilt[2],
        abs_error_linear_r: residual[0],
        abs_error_linear_g: residual[1],
        abs_error_linear_b: residual[2],
        mse_linear_rgb: sim.mse,
        psnr_linear_db: sim.psnr,
        psnr_peak: 1,
        error_gain: sim.errorGain,
        amplified_error_clips: residual.filter((v) => v * sim.errorGain > 1)
          .length,
        preview_gamut: gamut,
        preview_clipped: !inDisplay(preview, gamut),
        preview_r_8bit: channels[0],
        preview_g_8bit: channels[1],
        preview_b_8bit: channels[2],
      };
    }),
  );
}
