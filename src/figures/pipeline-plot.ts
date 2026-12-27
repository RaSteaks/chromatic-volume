import { canvasSettings, displayChannels, cssColor } from '../display';
import { el } from '../dom';
import { clamp } from '../model';
import {
  alternateSpace,
  type PipelineState,
  type PipelineView,
} from '../science/pipeline';
import {
  frameHeight,
  frameWidth,
  grayIndex,
  patchColumn,
  patchType,
  patchWidth,
  testStops,
  studioHeight,
  wedgeTop,
} from '../science/test-frame';
import { displayY, monitorInfo, type SignalFrame } from './pipeline-data';
import {
  axes,
  chartFont,
  frame,
  INK,
  label,
  polyline,
  SERIES,
  ticks,
} from './plot';
import { drawScope } from './scopes';

const accent = '#95d2fa';
const comparison = '#f0b35e';

export function previewImages(data: SignalFrame, view: PipelineView) {
  const sides = view === 'pipeline' ? (['a'] as const) : (['a', 'b'] as const);
  return sides.map((side) => {
    const image = el('canvas', { width: frameWidth, height: frameHeight });
    const ctx = image.getContext('2d', canvasSettings)!;
    const buffer = ctx.createImageData(frameWidth, frameHeight, canvasSettings);
    data.samples.forEach((sample, i) => {
      const channels = displayChannels(sample[side]!.preview);
      buffer.data.set(channels, 4 * i);
      buffer.data[4 * i + 3] = 255;
    });
    ctx.putImageData(buffer, 0, 0);
    return image;
  });
}

function layout(
  width: number,
  height: number,
  view: PipelineView,
  vectorscope: boolean,
) {
  const pad = width < 480 ? 12 : 22;
  const pair = view !== 'pipeline';
  // A vectorscope needs a square. Stack the two masters beside it on
  // wide surfaces instead of squeezing its graticule into a shallow strip.
  const beside = vectorscope && width >= 620;
  const columns = pair && width >= 570 && !beside ? 2 : 1;
  const rows = pair && columns === 1 ? 2 : 1;
  const gap = 14;
  const font = chartFont(width, 12);
  const cap = 2.4 * font;
  const ev = view === 'pipeline' ? 2 * font : 0;
  const scopeWidth = beside
    ? Math.min(width * 0.5, Math.max(height, 310))
    : width;
  const previewWidth = beside ? width - scopeWidth : width;
  const maxH =
    (height - (beside ? 0 : Math.max(178, height * 0.41)) - ev - gap) / rows -
    cap;
  const imageW = Math.min(
    (previewWidth - pad * 2 - (columns - 1) * gap) / columns,
    (maxH * frameWidth) / frameHeight,
  );
  const imageH = (imageW * frameHeight) / frameWidth;
  const start = (previewWidth - columns * imageW - (columns - 1) * gap) / 2;
  const offset = beside ? (height - rows * (cap + imageH) - gap) / 2 : 0;
  const images = Array.from({ length: pair ? 2 : 1 }, (_, i) => ({
    x: start + (i % columns) * (imageW + gap),
    y:
      offset +
      cap +
      Math.floor(i / columns) * (imageH + cap + (beside ? gap : 0)),
    width: imageW,
    height: imageH,
  }));
  return {
    font,
    images,
    scopeWidth,
    bottom: beside ? 0 : rows * (cap + imageH) + ev + gap,
  };
}

export function imageSampleAt(
  view: PipelineView,
  vectorscope: boolean,
  canvas: HTMLCanvasElement,
  event: PointerEvent,
) {
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  for (const image of layout(rect.width, rect.height, view, vectorscope)
    .images) {
    const u = (x - image.x) / image.width;
    const v = (y - image.y) / image.height;
    if (u >= 0 && u < 1 && v >= 0 && v < 1)
      return (
        Math.floor(v * frameHeight) * frameWidth + Math.floor(u * frameWidth)
      );
  }
  return null;
}

function mark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
) {
  ctx.beginPath();
  ctx.arc(x, y, size, 0, 2 * Math.PI);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#141414';
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
}

export function workName(work: PipelineState['work']) {
  return work === 'acescct' ? 'ACEScct' : 'DWG / Intermediate';
}
function outputLabel(id: PipelineState['monitor']) {
  const info = monitorInfo(id);
  if (info.primaries === 'BT.2020')
    return `${info.encoding} · ${info.peak} nit`;
  if (info.primaries === 'XYZ') return 'DCDM · 48 nit';
  return `${info.primaries} · ${info.peak} nit`;
}

export function drawPipeline(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  view: PipelineView,
  settings: PipelineState,
  data: SignalFrame,
  previews: HTMLCanvasElement[],
) {
  const { images, font, bottom, scopeWidth } = layout(
    width,
    height,
    view,
    view === 'monitor' && !!data.scope && settings.scope === 'vectorscope',
  );
  const index = settings.selected;
  const row = Math.floor(index / frameWidth);
  const col = index % frameWidth;
  const sample = data.samples[index];
  ctx.save();
  images.forEach((image, i) => {
    const { x, y, width: w, height: h } = image;
    const marker = previews.length === 1 ? '' : i ? 'B   ' : 'A   ';
    const name =
      view === 'workspace'
        ? workName(i ? alternateSpace(settings.work) : settings.work)
        : outputLabel(i ? settings.reference : settings.monitor);
    const nits = (i ? sample.b! : sample.a).nits;
    label(
      ctx,
      marker + name,
      x,
      y - font * 1.1,
      i ? comparison : accent,
      'left',
      font,
    );
    label(
      ctx,
      displayY(nits) + ' cd/m²',
      x + w,
      y - font * 1.1,
      INK.bright,
      'right',
      font,
    );
    ctx.drawImage(previews[i], x, y, w, h);
    // The two rows are exact constant patches. Redraw flat boundaries
    // to avoid inventing intermediate codes through bitmap filtering.
    for (const [top, end] of [
      [studioHeight, wedgeTop],
      [wedgeTop, frameHeight],
    ]) {
      for (let col = 0; col < testStops.length; col++) {
        const patch = data.samples[top * frameWidth + col * patchWidth];
        ctx.fillStyle = cssColor((i ? patch.b! : patch.a).preview);
        const left = x + ((col * patchWidth) / frameWidth) * w;
        ctx.fillRect(
          left,
          y + (top * h) / frameHeight,
          (patchWidth * w) / frameWidth,
          ((end - top) * h) / frameHeight,
        );
      }
    }
    if (view === 'workspace') {
      ctx.fillStyle = '#ffffff65';
      ctx.fillRect(x, y + ((row + 0.5) * h) / frameHeight, w, 1);
    }
    mark(
      ctx,
      x + ((col + 0.5) * w) / frameWidth,
      y + ((row + 0.5) * h) / frameHeight,
      font * 0.48,
    );
    if (view === 'pipeline') {
      for (const stop of testStops) {
        const current =
          patchType(index) === 'wedge' && patchColumn(index) === stop + 6;
        const text = stop === 0 ? '18%' : (stop > 0 ? '+' : '') + stop;
        label(
          ctx,
          text,
          x + ((stop + 6.5) * w) / 13,
          y + h + font,
          current ? accent : INK.text,
          'center',
          font,
        );
      }
    }
  });
  ctx.translate(width - scopeWidth, bottom);
  const h = height - bottom;
  if (view !== 'monitor') drawReadings(ctx, width, h, settings, view, data);
  else if (data.scope)
    drawScope(ctx, scopeWidth, h, data.scope, settings.scope, index);
  else drawCinema(ctx, width, h, data, index);
  ctx.restore();
}

function drawReadings(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  settings: PipelineState,
  view: 'pipeline' | 'workspace',
  data: SignalFrame,
) {
  const capture = view === 'pipeline';
  const font = chartFont(width, 11);
  const column = settings.selected % frameWidth;
  const row = Math.floor(settings.selected / frameWidth);
  const selected = capture ? patchColumn(settings.selected) - 6 : column;
  const samples = capture
    ? testStops.map((stop) => data.samples[grayIndex + patchWidth * stop])
    : data.samples.slice(row * frameWidth, (row + 1) * frameWidth);
  const x = capture ? testStops : samples.map((_, i) => i);
  const channels = capture
    ? [
        {
          name: '摄影机 G′',
          color: SERIES[1],
          values: samples.map((s) => s.log[1]),
        },
        {
          name: '工作 G',
          color: accent,
          values: samples.map((s) => s.work.output[1]),
        },
        {
          name: '输出 ' + data.channels[1],
          color: comparison,
          values: samples.map((s) => s.a.signal[1]),
        },
      ]
    : [
        {
          name: 'A · ' + workName(settings.work),
          color: accent,
          values: samples.map((s) => s.work.output[1]),
        },
        {
          name: 'B · ' + workName(alternateSpace(settings.work)),
          color: comparison,
          values: samples.map((s) => s.other.output[1]),
        },
      ];
  const real = channels.flatMap((line) => line.values);
  // Permit signed, extended Log values. Bound tick density on extreme
  // manual patches, which can span several thousand code units.
  const span = Math.max(1, ...real) - Math.min(0, ...real);
  const interval = span <= 1.5 ? 0.25 : 2 ** Math.ceil(Math.log2(span / 5));
  const low = Math.floor(Math.min(0, ...real) / interval) * interval;
  const high = Math.ceil(Math.max(1, ...real) / interval) * interval;
  const f = frame(width, height, [x[0], x[x.length - 1]], [low, high], {
    left: span > 10 ? 5 * font : 3.9 * font,
    top: 3.1 * font,
    right: 2 * font,
    bottom: 3.95 * font,
  });
  const labels = capture ? testStops : [0, 60, 120, 180, 240, frameWidth - 1];
  axes(ctx, f, {
    xTicks: labels,
    yTicks: ticks(low, high, interval),
    xLabel: capture
      ? '灰阶相对 18% 的曝光 / EV'
      : `第 ${row} 行的像素列 x · 调色后 G 码值`,
    xFormat: (n) => (capture && n > 0 ? '+' + n : String(n)),
    yFormat: (n) => n.toFixed(interval >= 1 ? 0 : 2),
  });
  const active = !capture || patchType(settings.selected) === 'wedge';
  if (active) {
    ctx.fillStyle = '#ffffff55';
    ctx.fillRect(f.sx(selected) - 0.5, f.top, 1, f.height);
  }
  channels.forEach((line, k) => {
    const left = width < 490 ? 10 : f.left;
    const step = (width - 2 * left) / channels.length;
    const pos = left + step * k;
    ctx.fillStyle = line.color;
    ctx.fillRect(pos, font, font, 2);
    label(ctx, line.name, pos + font + 5, font, line.color, 'left', font);
    const coords = x.map((v, index): [number, number] => [
      v,
      line.values[index],
    ]);
    polyline(ctx, f, coords, line.color, 1.8);
    if (capture)
      for (const [stop, value] of coords) {
        ctx.beginPath();
        ctx.arc(f.sx(stop), f.sy(value), 2.4, 0, 2 * Math.PI);
        ctx.fill();
      }
    if (active)
      mark(
        ctx,
        f.sx(selected),
        f.sy(line.values[capture ? selected + 6 : selected]),
        3.75,
      );
  });
}

function drawCinema(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: SignalFrame,
  selected: number,
) {
  const max = 2 ** data.bits - 1;
  const f = frame(width, height, [0, 3], [0, max], {
    left: 46,
    top: 32,
    right: 16,
    bottom: 36,
  });
  axes(ctx, f, { xTicks: [], yTicks: [0, Math.round(max / 2), max] });
  data.channels.forEach((channel, k) => {
    const sx = (i: number) => f.sx(k + ((i % frameWidth) + 0.5) / frameWidth);
    const dx = Math.max(1, f.width / (frameWidth * 3));
    const color = SERIES[k];
    label(
      ctx,
      channel + '   ' + data.codes[selected][k],
      f.sx(k + 0.5),
      14,
      color,
      'center',
      12,
    );
    ctx.fillStyle = color;
    ctx.beginPath();
    // Adjacent image rows often share the same code at a column. Each
    // mark is opaque, so emit that geometry only once in a vector plate.
    const seen = new Set<number>();
    data.codes.forEach((rgb, i) => {
      const key = (i % frameWidth) * (max + 1) + rgb[k];
      if (seen.has(key)) return;
      seen.add(key);
      const x = sx(i) - dx / 2;
      const y = f.sy(clamp(rgb[k], 0, max)) - 0.75;
      ctx.rect(
        Math.round(x * 100) / 100,
        Math.round(y * 100) / 100,
        Math.round(dx * 100) / 100,
        1.5,
      );
    });
    ctx.fill();
    mark(ctx, sx(selected), f.sy(data.codes[selected][k]), 4);
  });
  label(
    ctx,
    `A · ${data.bits}-bit Full · 图像水平位置`,
    width / 2,
    height - 15,
    INK.text,
    'center',
    12,
  );
}
