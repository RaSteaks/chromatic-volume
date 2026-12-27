import type { Vec3 } from '../model';
import { rgbToYCbCr, roundVideoCode, type YCbCrMatrix } from '../science/ycbcr';
import {
  chartFont,
  codeLimits,
  frame,
  INK,
  label,
  labelFont,
  SERIES,
  type CodeRange,
} from './plot';

export type ScopeMode = 'waveform' | 'parade' | 'vectorscope';
export type ScopeMatrix = YCbCrMatrix;

export interface ScopeSample {
  /** Normalized non-linear R′G′B′, before clipping for video or preview. */
  rgb: Vec3;
  /** Non-constant-luminance Y′ and signed Cb, Cr (nominally ±0.5). */
  ycbcr: Vec3;
  /** Rounded 10-bit values before applying the video data limits. */
  rawRgbCode: Vec3;
  rawYcbcrCode: Vec3;
  /** Actual 10-bit video codes, including narrow-range headroom and footroom. */
  rgbCode: Vec3;
  ycbcrCode: Vec3;
  /** A source R′, G′ or B′ exceeds its nominal 0…1 range. */
  outside: boolean;
}

export interface ScopeAnalysis {
  width: number;
  height: number;
  matrix: ScopeMatrix;
  range: CodeRange;
  pixels: ScopeSample[];
  /** Extrema of the Y′ video code, including any excursions. */
  minCode: number;
  maxCode: number;
  outsideCount: number;
}

const outsideNominal = (v: number) => v < -1e-7 || v > 1 + 1e-7;
const chromaSpan = (range: CodeRange) => (range === 'legal' ? 896 : 1023);

/** One 4:4:4 sample. The caller has already applied the display transfer. */
export function scopeSample(
  rgb: Vec3,
  matrix: ScopeMatrix,
  range: CodeRange,
): ScopeSample {
  const [r, g, b] = rgb;
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b))
    throw new RangeError('示波器需要有限的 R′G′B′ 信号。');
  const ycbcr = rgbToYCbCr(rgb, matrix);
  const [black, white] = codeLimits(10, range);
  const luma = (v: number) => roundVideoCode(black + (white - black) * v);
  const chroma = (v: number) => roundVideoCode(512 + chromaSpan(range) * v);
  const rawRgbCode: Vec3 = [luma(r), luma(g), luma(b)];
  const rawYcbcrCode: Vec3 = [
    luma(ycbcr[0]),
    chroma(ycbcr[1]),
    chroma(ycbcr[2]),
  ];
  // Narrow range reserves four words at either end for interface timing.
  // Keep codes below black and above white up to the video data limits.
  const reserved = range === 'legal' ? 4 : 0;
  const video = (code: number) =>
    Math.min(1023 - reserved, Math.max(reserved, code));
  return {
    rgb: [r, g, b],
    ycbcr,
    rawRgbCode,
    rawYcbcrCode,
    rgbCode: rawRgbCode.map(video) as Vec3,
    ycbcrCode: rawYcbcrCode.map(video) as Vec3,
    outside: rgb.some(outsideNominal),
  };
}

/** Row-major pixels of one image. Waveform x is the actual source column. */
export function analyzeScope(
  pixels: readonly Vec3[],
  width: number,
  height: number,
  matrix: ScopeMatrix,
  range: CodeRange,
): ScopeAnalysis {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height !== pixels.length
  )
    throw new RangeError('图像尺寸与行优先像素数量不符。');
  let minCode = 1023,
    maxCode = 0,
    outsideCount = 0;
  const samples = pixels.map((rgb) => {
    const sample = scopeSample(rgb, matrix, range);
    minCode = Math.min(minCode, sample.ycbcrCode[0]);
    maxCode = Math.max(maxCode, sample.ycbcrCode[0]);
    if (sample.outside) outsideCount++;
    return sample;
  });
  return {
    width,
    height,
    matrix,
    range,
    pixels: samples,
    minCode,
    maxCode,
    outsideCount,
  };
}

const WARNING = '#ffc268';
const PHOSPHOR = '#aaebd7';
const CHANNELS = ['R′', 'G′', 'B′'];
type Trace = 'luma' | 'chroma' | number;

/**
 * Integrate coincident samples in code space. A waveform folds rows onto
 * the same column, while a vectorscope folds all pixels onto the Cb/Cr plane.
 * Logarithmic density bands require only a few paths even in an SVG export.
 */
function trace(
  ctx: CanvasRenderingContext2D,
  image: ScopeAnalysis,
  channel: Trace,
  sx: (x: number) => number,
  sy: (y: number) => number,
  dotWidth: number,
  dotHeight: number,
) {
  const bins = new Map<number, number>();
  for (let i = 0; i < image.pixels.length; i++) {
    const p = image.pixels[i];
    const x = channel === 'chroma' ? p.ycbcrCode[1] : i % image.width;
    const y =
      typeof channel === 'number'
        ? p.rgbCode[channel]
        : p.ycbcrCode[channel === 'luma' ? 0 : 2];
    const outside =
      typeof channel === 'number' ? outsideNominal(p.rgb[channel]) : p.outside;
    const key = x * 1024 + y;
    const count = bins.get(key) ?? 0;
    // An excursion stays visible even if nominal pixels share its code.
    bins.set(key, outside || count < 0 ? -1 : count + 1);
  }
  const bands = Array.from({ length: 7 }, (): number[] => []);
  for (const [key, count] of bins)
    bands[count < 0 ? 6 : Math.min(5, Math.floor(Math.log2(count)))].push(key);

  const color = typeof channel === 'number' ? SERIES[channel] : PHOSPHOR;
  ctx.save();
  bands.forEach((keys, level) => {
    if (!keys.length) return;
    ctx.globalAlpha = Math.min(1, 0.55 + 0.09 * level);
    ctx.fillStyle = level === 6 ? WARNING : color;
    ctx.beginPath();
    for (const key of keys) {
      const left = sx(Math.floor(key / 1024)) - dotWidth / 2;
      const top = sy(key % 1024) - dotHeight / 2;
      // Keep long SVG paths compact while retaining sub-pixel positions.
      ctx.rect(
        Math.round(left * 100) / 100,
        Math.round(top * 100) / 100,
        dotWidth,
        dotHeight,
      );
    }
    ctx.fill();
  });
  ctx.restore();
}

function marker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
) {
  ctx.beginPath();
  ctx.arc(x, y, size * 0.4, 0, 2 * Math.PI);
  ctx.strokeStyle = '#080808';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.strokeStyle = INK.bright;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.lineWidth = 1;
}

function waveform(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  image: ScopeAnalysis,
  parade: boolean,
  selected: number | null,
  size: number,
) {
  const plot = frame(width, height, [0, image.width], [0, 1023], {
    left: size * 3.6,
    right: size,
    top: size * 2.7,
    bottom: size * 2.5,
  });
  const [black, white] = codeLimits(10, image.range);
  const y = plot.sy;
  if (image.range === 'legal') {
    ctx.fillStyle = '#ffc2680d';
    ctx.fillRect(plot.left, y(1023), plot.width, y(white) - y(1023));
    ctx.fillRect(plot.left, y(black), plot.width, y(0) - y(black));
  }
  const steps = plot.height >= size * 7 ? 4 : 2;
  const ticks = Array.from({ length: steps + 1 }, (_, i) =>
    Math.round(black + (i * (white - black)) / steps),
  );
  if (image.range === 'legal' && plot.height >= size * 21) ticks.push(0, 1023);
  for (const code of ticks) {
    const nominal = code === black || code === white;
    ctx.fillStyle = nominal ? INK.axis : INK.grid;
    ctx.fillRect(plot.left, y(code) - 0.5, plot.width, 1);
    label(
      ctx,
      String(code),
      plot.left - 7,
      y(code),
      nominal ? INK.bright : INK.text,
      'right',
      size,
    );
  }
  const panes = parade ? 3 : 1;
  const gap = 5;
  const paneWidth = (plot.width - gap * (panes - 1)) / panes;
  const sample = selected === null ? undefined : image.pixels[selected];
  const column = (selected ?? 0) % image.width;
  const bottom = height - size;
  for (let i = 0; i < panes; i++) {
    const left = plot.left + i * (paneWidth + gap);
    // A pixel occupies the interval [column, column + 1) in its pane.
    const x = (column: number) =>
      left + ((column + 0.5) * paneWidth) / image.width;
    for (let j = 0; j <= 4; j++) {
      ctx.fillStyle = j === 0 || j === 4 ? INK.axis : INK.grid;
      ctx.fillRect(left + (paneWidth * j) / 4 - 0.5, plot.top, 1, plot.height);
    }
    if (sample) {
      ctx.fillStyle = '#ffffff45';
      ctx.fillRect(x(column) - 0.5, plot.top, 1, plot.height);
    }
    const dotWidth = Math.max(
      1,
      Math.round((100 * paneWidth) / image.width) / 100,
    );
    trace(ctx, image, parade ? i : 'luma', x, y, dotWidth, 1.6);
    if (sample)
      marker(
        ctx,
        x(column),
        y(parade ? sample.rgbCode[i] : sample.ycbcrCode[0]),
        size,
      );
    if (parade) {
      const value =
        sample && paneWidth > 5 * size ? '  ' + sample.rgbCode[i] : '';
      label(
        ctx,
        CHANNELS[i] + value,
        left + paneWidth / 2,
        bottom,
        SERIES[i],
        'center',
        size,
      );
    } else {
      const details = sample
        ? 'x ' + column + '   ·   Y′ ' + sample.ycbcrCode[0]
        : '画面列 x';
      label(
        ctx,
        details,
        left + paneWidth / 2,
        bottom,
        INK.text,
        'center',
        size,
      );
      if (paneWidth > size * 18 && image.width > 1) {
        label(ctx, '0', left, bottom, INK.text, 'left', size);
        label(
          ctx,
          String(image.width - 1),
          left + paneWidth,
          bottom,
          INK.text,
          'right',
          size,
        );
      }
    }
  }
}

// Colour bars in hue order. The 75% and 100% targets refer to encoded RGB
// amplitudes, not chroma radii. Their positions depend on the active matrix.
const BARS: { name: string; rgb: Vec3; color: string }[] = [
  { name: 'R', rgb: [1, 0, 0], color: SERIES[0] },
  { name: 'Mg', rgb: [1, 0, 1], color: SERIES[6] },
  { name: 'B', rgb: [0, 0, 1], color: SERIES[2] },
  { name: 'Cy', rgb: [0, 1, 1], color: SERIES[5] },
  { name: 'G', rgb: [0, 1, 0], color: SERIES[1] },
  { name: 'Yl', rgb: [1, 1, 0], color: SERIES[7] },
];

function vectorscope(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  image: ScopeAnalysis,
  selected: number | null,
  size: number,
) {
  const pad = { left: size, right: size, top: size * 2.5, bottom: size * 2.5 };
  const f = frame(width, height, [-0.66, 0.66], [-0.66, 0.66], pad, true);
  const cx = f.sx(0),
    cy = f.sy(0);
  const span = chromaSpan(image.range);
  const x = (code: number) => f.sx((code - 512) / span);
  const y = (code: number) => f.sy((code - 512) / span);
  // Equal axis scales preserve hue angle. The rings are in signed Cb/Cr
  // units. The hexagon bounds all nominal RGB signals in this projection.
  for (let tick = 1; tick <= 5; tick++) {
    ctx.beginPath();
    ctx.arc(cx, cy, f.sx(tick / 10) - cx, 0, 2 * Math.PI);
    ctx.strokeStyle = tick === 5 ? INK.axis : INK.grid;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(f.sx(-0.58), cy);
  ctx.lineTo(f.sx(0.58), cy);
  ctx.moveTo(cx, f.sy(-0.58));
  ctx.lineTo(cx, f.sy(0.58));
  ctx.strokeStyle = INK.axis;
  ctx.stroke();
  const targets = BARS.map((bar) => {
    const point = (rgb: Vec3) => {
      const code = scopeSample(rgb, image.matrix, image.range).ycbcrCode;
      return { x: x(code[1]), y: y(code[2]) };
    };
    return {
      ...bar,
      full: point(bar.rgb),
      inner: point(bar.rgb.map((v) => v * 0.75) as Vec3),
    };
  });
  ctx.beginPath();
  ctx.moveTo(targets[0].full.x, targets[0].full.y);
  for (const target of targets.slice(1))
    ctx.lineTo(target.full.x, target.full.y);
  ctx.closePath();
  ctx.strokeStyle = '#ffffff30';
  ctx.stroke();
  trace(ctx, image, 'chroma', x, y, 1.8, 1.8);
  const radius = Math.min(5, f.width * 0.017);
  for (const target of targets) {
    ctx.strokeStyle = target.color;
    for (const p of [target.inner, target.full])
      ctx.strokeRect(p.x - radius, p.y - radius, 2 * radius, 2 * radius);
    const dx = target.full.x - cx,
      dy = target.full.y - cy;
    const offset = (radius + size * 0.85) / Math.hypot(dx, dy);
    label(
      ctx,
      target.name,
      target.full.x + offset * dx,
      target.full.y + offset * dy,
      target.color,
      'center',
      size,
    );
  }
  label(ctx, '+Cb', f.sx(0.58), cy - size, INK.text, 'center', size);
  label(ctx, '+Cr', cx + size * 0.5, f.sy(0.56), INK.text, 'left', size);
  const sample = selected === null ? undefined : image.pixels[selected];
  if (sample) {
    const [, cb, cr] = sample.ycbcrCode;
    marker(ctx, x(cb), y(cr), size);
    label(
      ctx,
      'Cb ' + cb + '   Cr ' + cr,
      width - size,
      height - size,
      INK.bright,
      'right',
      size,
    );
  }
  label(ctx, '色条 75% / 100%', size, height - size, INK.text, 'left', size);
}

/** Paint within the caller's local coordinate system. Selection is zero-based. */
export function drawScope(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  analysis: ScopeAnalysis,
  mode: ScopeMode,
  selected: number | null = null,
) {
  if (width < 150 || height < 90) return;
  const size = chartFont(width, width < 300 || height < 160 ? 10 : 11);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.fillStyle = INK.canvas;
  ctx.fillRect(0, 0, width, height);
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  const title = {
    waveform: 'Y′ 波形',
    parade: 'RGB Parade',
    vectorscope: 'Cb / Cr 矢量',
  }[mode];
  const standard = analysis.matrix === 'bt709' ? 'BT.709' : 'BT.2020 NCL';
  const range = analysis.range === 'legal' ? 'Legal' : 'Full';
  const info = (width >= 250 ? standard + '   ·   ' : '') + '10-bit ' + range;
  label(ctx, title, size, size * 1.1, INK.bright, 'left', size);
  label(ctx, info, width - size, size * 1.1, INK.text, 'right', size);
  if (analysis.outsideCount) {
    ctx.font = labelFont(size);
    const left = ctx.measureText(title).width + size * 2;
    const space = width - left - ctx.measureText(info).width - size * 2;
    const text = 'RGB 越界 ' + analysis.outsideCount;
    label(
      ctx,
      ctx.measureText(text).width < space ? text : '●',
      left,
      size * 1.1,
      WARNING,
      'left',
      size,
    );
  }
  if (mode === 'vectorscope')
    vectorscope(ctx, width, height, analysis, selected, size);
  else
    waveform(ctx, width, height, analysis, mode === 'parade', selected, size);
  ctx.restore();
}
