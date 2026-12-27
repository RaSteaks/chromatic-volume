import { roundVideoCode } from '../science/ycbcr';
import { platePainters } from '../plate-source';
import { presenting } from '../presentation';
import { bindCanvasPointer } from '../canvas-input';
import {
  canvasSettings,
  clipToDisplay,
  cssColor,
  displayGamut,
  inDisplay,
  linearFromDisplay,
  linearToDisplay,
} from '../display';
import Color from 'colorjs.io';
import { button, el, icon, slider } from '../dom';
import type { Vec3 } from '../model';

export const INK = {
  canvas: '#161616',
  grid: '#ffffff13',
  axis: '#ffffff35',
  text: '#bdbdbd',
  bright: '#f3f3f3',
};
export const SERIES = [
  '#e0797a',
  '#7fc8a9',
  '#7ea6e8',
  '#f0b35e',
  '#b6a0f4',
  '#5cc8d6',
  '#e993c9',
  '#c9cf6a',
];

/** A HiDPI 2D canvas that repaints on resize. */
export function createCanvas(
  host: HTMLElement,
  paint: (ctx: CanvasRenderingContext2D, width: number, height: number) => void,
  label: string,
) {
  const canvas = el('canvas', { role: 'img', 'aria-label': label });
  host.append(canvas);
  const ctx = canvas.getContext('2d', canvasSettings)!;
  platePainters.set(canvas, paint);
  canvas.dataset.display = displayGamut;
  let width = 0,
    height = 0,
    frame = 0;
  const redraw = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(width * ratio),
        h = Math.round(height * ratio);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = INK.canvas;
      ctx.fillRect(0, 0, width, height);
      paint(ctx, width, height);
      canvas.dataset.painted = String(Number(canvas.dataset.painted ?? 0) + 1);
    });
  };
  const observer = new ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    redraw();
  });
  observer.observe(canvas);
  return {
    canvas,
    redraw,
    destroy() {
      observer.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}

export interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
  x: [number, number];
  y: [number, number];
  sx: (x: number) => number;
  sy: (y: number) => number;
  /** Canvas pixel → data value. */
  ix: (px: number) => number;
  iy: (py: number) => number;
}
/** Map a data rectangle into the canvas; `equal` keeps one unit square. */
export function frame(
  width: number,
  height: number,
  x: [number, number],
  y: [number, number],
  pad = { left: 52, right: 20, top: 20, bottom: 42 },
  equal = false,
): Frame {
  let w = width - pad.left - pad.right,
    h = height - pad.top - pad.bottom;
  let left = pad.left,
    top = pad.top;
  if (equal) {
    const scale = Math.min(w / (x[1] - x[0]), h / (y[1] - y[0]));
    const nw = scale * (x[1] - x[0]),
      nh = scale * (y[1] - y[0]);
    left += (w - nw) / 2;
    top += (h - nh) / 2;
    w = nw;
    h = nh;
  }
  return {
    left,
    top,
    width: w,
    height: h,
    x,
    y,
    sx: (v) => left + ((v - x[0]) / (x[1] - x[0])) * w,
    sy: (v) => top + h - ((v - y[0]) / (y[1] - y[0])) * h,
    ix: (px) => x[0] + ((px - left) / w) * (x[1] - x[0]),
    iy: (py) => y[0] + ((top + h - py) / h) * (y[1] - y[0]),
  };
}
export function ticks(from: number, to: number, step: number) {
  const values: number[] = [];
  for (let v = Math.ceil(from / step - 1e-9) * step; v <= to + 1e-9; v += step)
    values.push(Math.round(v / step) * step);
  return values;
}
/** Allow larger type on projected figures without crowding phone plots. */
export function chartFont(width: number, base = 12) {
  return presenting() && width >= 620
    ? base + Math.min(5, Math.floor(width / 370) + 1)
    : base;
}
export function axes(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  options: {
    xTicks: number[];
    yTicks: number[];
    xLabel?: string;
    shortXLabel?: string;
    yLabel?: string;
    xFormat?: (v: number) => string;
    yFormat?: (v: number) => string;
    /** Baseline of the x-axis title below the plot; spectral plots move it
     *  under their wavelength band. */
    xLabelOffset?: number;
  },
) {
  ctx.save();
  ctx.lineWidth = 1;
  const fontSize = chartFont(f.width);
  const yTitleSize = Math.min(
    fontSize,
    Math.floor((f.left - 7 - fontSize * 2.5) * 0.95),
  );
  ctx.font = `${fontSize}px ui-monospace, SFMono-Regular, monospace`;
  ctx.fillStyle = INK.text;
  ctx.strokeStyle = INK.grid;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  let lastLabelRight = -Infinity;
  for (const v of options.xTicks) {
    const x = Math.round(f.sx(v)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, f.top);
    ctx.lineTo(x, f.top + f.height);
    ctx.stroke();
    // Fit the measured text to the data rectangle, which can be much narrower
    // than the canvas for equal-unit axes. Each gridline is still drawn.
    const text = (options.xFormat ?? String)(v);
    if (!text) continue;
    const halfWidth = ctx.measureText(text).width / 2;
    if (x - halfWidth < lastLabelRight + 4) continue;
    ctx.fillText(text, x, f.top + f.height + 6);
    lastLabelRight = x + halfWidth;
  }
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  let previousY = Infinity;
  for (const v of options.yTicks) {
    const y = Math.round(f.sy(v)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(f.left, y);
    ctx.lineTo(f.left + f.width, y);
    ctx.stroke();
    if (Math.abs(y - previousY) < fontSize + 2) continue;
    ctx.fillText((options.yFormat ?? String)(v), f.left - 7, y);
    previousY = y;
  }
  ctx.strokeStyle = INK.axis;
  ctx.strokeRect(f.left + 0.5, f.top + 0.5, f.width, f.height);
  ctx.font = labelFont(fontSize);
  if (options.xLabel) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const x = f.left + f.width / 2;
    const room = Math.max(
      1,
      2 * Math.min(x, ctx.canvas.width / ctx.getTransform().a - x) - 8,
    );
    const title =
      options.shortXLabel && ctx.measureText(options.xLabel).width > room
        ? options.shortXLabel
        : options.xLabel;
    ctx.fillText(
      title,
      x,
      f.top + f.height + (options.xLabelOffset ?? fontSize + 26),
      room,
    );
  }
  if (options.yLabel) {
    ctx.font = labelFont(Math.max(11, yTitleSize));
    ctx.translate(Math.max(10, f.left - 55), f.top + f.height / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(options.yLabel, 0, 0, Math.max(1, f.height + 10));
  }
  ctx.restore();
}
export function polyline(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  points: [number, number][],
  color: string,
  width = 1.6,
  dash: number[] = [],
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(f.left, f.top, f.width, f.height);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  // Round caps would eat into the gaps of a dashed line.
  ctx.lineCap = dash.length ? 'butt' : 'round';
  ctx.setLineDash(dash);
  ctx.beginPath();
  let pen = false;
  for (const [x, y] of points) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      pen = false;
      continue;
    }
    if (pen) ctx.lineTo(f.sx(x), f.sy(y));
    else ctx.moveTo(f.sx(x), f.sy(y));
    pen = true;
  }
  ctx.stroke();
  ctx.restore();
}
export const labelFont = (size: number) =>
  `${size}px -apple-system, "PingFang SC", sans-serif`;
export function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color = INK.text,
  align: CanvasTextAlign = 'left',
  size = 11,
) {
  ctx.save();
  ctx.font = labelFont(size);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
  ctx.restore();
}

/**
 * Point at a figure to read values: pointer hover or drag, and arrow keys
 * (Shift for larger steps) once the canvas has focus. Positions are CSS
 * pixels inside the canvas; `null` means the pointer left.
 */
export function probe(
  canvas: HTMLCanvasElement,
  onProbe: (point: { x: number; y: number } | null) => void,
  currentPosition: () => { x: number; y: number } | null,
  toggleLock?: () => void,
) {
  canvas.tabIndex = 0;
  canvas.dataset.probe = '';
  const at = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    onProbe({ x: event.clientX - rect.left, y: event.clientY - rect.top });
  };
  const unbindPointer = bindCanvasPointer(canvas, {
    tap(event) {
      at(event);
      // Touch has no hover or mouse-leave reset. Every tap can replace
      // the previous reading directly, without an intervening unlock.
      if (event.pointerType === 'mouse') toggleLock?.();
    },
    drag: at,
    hover: at,
  });
  const leave = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') onProbe(null);
  };
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && toggleLock) {
      event.preventDefault();
      if (!event.repeat) toggleLock();
      return;
    }
    const step = event.shiftKey ? 24 : 4;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = delta[event.key];
    if (!move) return;
    event.preventDefault();
    // A pointer can move while a reading is locked. Scale and coordinate
    // changes also invalidate old pixels. Start at the visible sample.
    const anchor = currentPosition() ?? {
      x: canvas.clientWidth / 2,
      y: canvas.clientHeight / 2,
    };
    onProbe({
      x: Math.min(Math.max(anchor.x + move[0], 0), canvas.clientWidth),
      y: Math.min(Math.max(anchor.y + move[1], 0), canvas.clientHeight),
    });
  };
  canvas.addEventListener('pointerleave', leave);
  canvas.addEventListener('keydown', key);
  return () => {
    unbindPointer();
    canvas.removeEventListener('pointerleave', leave);
    canvas.removeEventListener('keydown', key);
  };
}
/** Snap pointers and keyboard navigation to the same sampling grid. A
 * four-pixel keyboard step can skip or repeat samples after a resize. */
export function axisProbe(
  canvas: HTMLCanvasElement,
  getFrame: () => Frame | undefined,
  select: (value: number) => void,
) {
  let min: number, max: number, step: number, value: number;
  canvas.tabIndex = 0;
  canvas.dataset.probe = '';
  canvas.setAttribute('role', 'slider');
  canvas.setAttribute(
    'aria-description',
    '方向键逐点移动，Shift 加方向键移动十个采样点，Home 和 End 定位两端。',
  );
  const choose = (coordinate: number) => {
    const snapped = min + Math.round((coordinate - min) / step) * step;
    select(Math.min(max, Math.max(min, snapped)));
  };
  const at = (event: PointerEvent) => {
    const f = getFrame();
    if (f) choose(f.ix(event.clientX - canvas.getBoundingClientRect().left));
  };
  const key = (event: KeyboardEvent) => {
    const jump = event.shiftKey ? 10 * step : step;
    const positions = new Map([
      ['ArrowLeft', value - jump],
      ['ArrowDown', value - jump],
      ['ArrowRight', value + jump],
      ['ArrowUp', value + jump],
      ['Home', min],
      ['End', max],
    ]);
    const next = positions.get(event.key);
    if (next === undefined) return;
    event.preventDefault();
    choose(next);
  };
  const stop = bindCanvasPointer(canvas, { tap: at, hover: at, drag: at });
  canvas.addEventListener('keydown', key);
  return {
    set(
      current: number,
      spacing: number,
      first: number,
      last: number,
      text: string,
    ) {
      min = first;
      max = last;
      step = spacing;
      value = current;
      canvas.setAttribute('aria-valuemin', String(first));
      canvas.setAttribute('aria-valuemax', String(last));
      canvas.setAttribute('aria-valuenow', String(current));
      canvas.setAttribute('aria-valuetext', text);
    },
    destroy() {
      stop();
      canvas.removeEventListener('keydown', key);
    },
  };
}

/** Crosshair marker at a canvas position, clipped to the frame. */
export function crosshair(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  x: number,
  y: number,
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(f.left, f.top, f.width, f.height);
  ctx.clip();
  ctx.strokeStyle = '#ffffff60';
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(x + 0.5, f.top);
  ctx.lineTo(x + 0.5, f.top + f.height);
  ctx.moveTo(f.left, y + 0.5);
  ctx.lineTo(f.left + f.width, y + 0.5);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = INK.bright;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// ------------------------------------------------------------ code values
export type CodeRange = 'full' | 'legal';
export const codeRanges = [
  { id: 'full', name: 'Full range' },
  { id: 'legal', name: 'Legal range' },
] as const;
/** Black and white code values: full 0…2ⁿ−1, legal 16·2ⁿ⁻⁸…235·2ⁿ⁻⁸ (ITU-R BT.709 / BT.2100 narrow). */
export function codeLimits(bits: number, range: CodeRange): [number, number] {
  return range === 'full'
    ? [0, 2 ** bits - 1]
    : [16 * 2 ** (bits - 8), 235 * 2 ** (bits - 8)];
}
/** Normalized signal → integer code value, clamped to the n-bit container. */
export function codeValue(signal: number, bits: number, range: CodeRange) {
  const [black, white] = codeLimits(bits, range);
  const code = roundVideoCode(black + signal * (white - black));
  return Math.min(Math.max(code, 0), 2 ** bits - 1);
}
/** Code values per unit of normalized signal. */
export const codeSpan = (bits: number, range: CodeRange) => {
  const [black, white] = codeLimits(bits, range);
  return white - black;
};
export const rangeLabel = (bits: number, range: CodeRange) => {
  const [black, white] = codeLimits(bits, range);
  return `${bits}-bit ${range === 'full' ? 'Full' : 'Legal'} ${black}–${white}`;
};

/** Decide the sign after rounding so a sub-precision residual never shows as −0. */
export function formatReadout(value: number, digits = 4, signed = false) {
  const magnitude = Math.abs(value).toFixed(digits);
  if (value < 0 && Number(magnitude) !== 0) return '-' + magnitude;
  return signed ? '+' + magnitude : magnitude;
}

/** Reserve a formatted number's full width when a slider can change its sign. */
export function readoutTable(
  head: string[],
  rows: (string | Node)[][],
  numericChars?: number,
) {
  // Actual table semantics retain header associations when a reader
  // navigates cells without seeing their alignment or colour.
  const table = el(
    'table',
    numericChars
      ? { style: `table-layout:fixed; --column:${numericChars}ch` }
      : {},
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        ...head.map((name, i) =>
          el(
            'th',
            {
              class: i ? 'head' : 'head key',
              scope: 'col',
              ...(name ? {} : { 'aria-label': i ? '值' : '项目' }),
            },
            name,
          ),
        ),
      ),
    ),
    el(
      'tbody',
      {},
      ...rows.map((row) =>
        el(
          'tr',
          {},
          ...row.map((cell, i) =>
            i
              ? el('td', {}, cell)
              : el('th', { scope: 'row', class: 'key' }, cell),
          ),
        ),
      ),
    ),
  );
  return el('div', { class: 'readout-grid' }, table);
}

/**
 * D65 XYZ → the colour as shown: encoded sRGB clipped to the display gamut
 * (so it may exceed 0–1 on a Display P3 canvas), and whether clipping happened.
 */
export function displayRgb(xyz: Vec3): { rgb: Vec3; clipped: boolean } {
  const rgb = Color.Space.get('xyz-d65').to('srgb', xyz) as Vec3;
  return { rgb: clipToDisplay(rgb), clipped: !inDisplay(rgb) };
}
/** CSS colour for encoded sRGB, clipped to the display gamut. */
export const css = (rgb: Vec3, alpha = 1) => cssColor(rgb, displayGamut, alpha);
/**
 * Linear-light XYZ at full brightness: negative display channels are clipped
 * and the largest linear display channel is scaled to 1. Returns encoded sRGB.
 */
export function chromaticityColor(xyz: Vec3): Vec3 {
  const linear = linearToDisplay(
    Color.Space.get('xyz-d65').to('srgb-linear', xyz) as Vec3,
  ).map((v) => Math.max(v, 0));
  const peak = Math.max(...linear) || 1;
  return Color.Space.get('srgb-linear').to(
    'srgb',
    linearFromDisplay(linear.map((v) => v / peak)) as Vec3,
  ) as Vec3;
}

/** One group of controls under a figure: a short visible label and its controls. */
export function step(label: string, ...children: (Node | string | null)[]) {
  return el(
    'div',
    { class: 'figure-step' },
    el('span', { class: 'step-label' }, label),
    ...children,
  );
}
export { stepNote } from '../dom';

/**
 * A slider with a play button. Playback always starts paused, so a figure
 * opens on a stable, readable state. Manual scrubbing takes over from the clock.
 */
export function playback(options: {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** Units per second. */
  speed: number;
  bounce?: boolean;
  format?: (v: number) => string;
  onChange: (value: number) => void;
}) {
  let value = options.value,
    direction = 1,
    playing = false,
    frame = 0,
    last = 0;
  const control = slider(
    options.id,
    options.label,
    value,
    options.min,
    options.max,
    options.step,
    (v) => {
      pause();
      value = v;
      options.onChange(v);
    },
    options.format,
  );
  const toggle = button('播放', () => (playing ? pause() : play()), {
    icon: 'play',
    class: 'button subtle play-button',
  });
  const tick = (time: number) => {
    frame = 0;
    if (!playing) return;
    if (document.hidden) {
      last = 0;
      frame = requestAnimationFrame(tick);
      return;
    }
    const dt = last ? Math.min(time - last, 80) / 1000 : 0;
    last = time;
    value += direction * options.speed * dt;
    if (value > options.max || value < options.min) {
      if (options.bounce) {
        direction *= -1;
        value = Math.min(Math.max(value, options.min), options.max);
      } else value = options.min;
    }
    // Keep fractional progress between frames, but plot the exact sample a
    // user can reproduce by moving the slider to the same position.
    const sampled = control.set(value);
    options.onChange(sampled);
    frame = requestAnimationFrame(tick);
  };
  const render = () => {
    toggle.setAttribute('aria-pressed', String(playing));
    toggle.replaceChildren(
      icon(playing ? 'pause' : 'play'),
      playing ? '暂停' : '播放',
    );
  };
  function play() {
    playing = true;
    last = 0;
    render();
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function pause() {
    if (!playing) return;
    playing = false;
    cancelAnimationFrame(frame);
    frame = 0;
    render();
  }
  // A held thumb may emit no input until it moves. Stop the clock on contact
  // as well as on input from a keyboard or assistive technology.
  control.input.addEventListener('pointerdown', pause);
  render();
  return {
    element: el('div', { class: 'playback' }, toggle, control.element),
    set(v: number) {
      value = control.set(v);
      options.onChange(value);
    },
    pause,
    destroy() {
      control.input.removeEventListener('pointerdown', pause);
      playing = false;
      cancelAnimationFrame(frame);
    },
  };
}

/** A small segmented choice. */
export function segmented<T extends string>(
  label: string,
  choices: readonly { id: T; name: string }[],
  value: T,
  onChange: (value: T) => void,
) {
  const buttons = choices.map((choice) => {
    const item = button(
      choice.name,
      () => {
        buttons.forEach((b) =>
          b.setAttribute('aria-pressed', String(b === item)),
        );
        onChange(choice.id);
      },
      { class: 'segment' },
    );
    item.setAttribute('aria-pressed', String(choice.id === value));
    item.dataset.choice = choice.id;
    return item;
  });
  return el(
    'div',
    { class: 'segmented', role: 'group', 'aria-label': label },
    ...buttons,
  );
}
export function select<T extends string>(
  label: string,
  choices: readonly { id: T; name: string }[],
  value: T,
  onChange: (value: T) => void,
) {
  const input = el(
    'select',
    { 'aria-label': label },
    ...choices.map((c) => el('option', { value: c.id }, c.name)),
  );
  input.value = value;
  input.addEventListener('change', () => onChange(input.value as T));
  return el('label', { class: 'figure-select' }, el('span', {}, label), input);
}
