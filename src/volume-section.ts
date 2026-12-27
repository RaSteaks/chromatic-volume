import { cssColor } from './display';
import { button, el, slider } from './dom';
import {
  axes,
  createCanvas,
  formatReadout,
  frame,
  label,
  ticks,
} from './figures/plot';
import { clamp, type LabState, type Vec3 } from './model';
import { oklabSamples } from './sample-analysis';
import { convertColor, getTarget } from './targets';

type Point = [number, number];
type Segment = [Point, Point];

function sectionTicks([min, max]: [number, number]) {
  // A D65 white can land at L = 1 + one ulp after conversion. Use the
  // nominal span for tick selection only, so 0.2 steps do not jump to 0.5.
  const range = Number((max - min).toPrecision(12));
  const decade = 10 ** Math.floor(Math.log10(range));
  const step =
    [0.1, 0.2, 0.5, 1].map((n) => n * decade).find((n) => n * 5 >= range) ??
    decade;
  // Steps are 1, 2 or 5 times a power of ten. Round only the labels so
  // fractional multiples such as 3 × 0.2 don't crowd out the end ticks.
  const digits = Math.max(0, -Math.floor(Math.log10(step)));
  return {
    values: ticks(min, max, step),
    format: (value: number) => formatReadout(value, digits),
  };
}

/**
 * Intersect the six sampled RGB faces with a plane in Oklab. Splitting every
 * quad on the same diagonal avoids ambiguous crossings after a nonlinear Look.
 * These segments describe the mapped faces, not a convex hull or a proof that
 * the mapping stays one-to-one inside the cube.
 */
export function sectionLines(lab: Vec3[], state: LabState) {
  const lines: Segment[] = [];
  if (!lab.length) return lines; // A LUT may still need its file or encodings.
  const lightness = state.slice === 'lightness';
  const angle = (state.sliceHue * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Local x, y and signed distance. At fixed hue use the ray C >= 0 only.
  // atan2 → degrees → radians and colour-space round trips can leave a
  // numerically coplanar vertex a few ulps to either side of the plane.
  const vertices = lab.map(([l, a, b]): Vec3 => {
    const epsilon = 1e-12 * Math.max(1, Math.abs(l), Math.abs(a), Math.abs(b));
    const distance = lightness ? l - state.sliceL : b * cos - a * sin;
    const d = Math.abs(distance) <= epsilon ? 0 : distance;
    if (lightness) return [a, b, d];
    const c = a * cos + b * sin;
    return [Math.abs(c) <= epsilon ? 0 : c, l, d];
  });
  const planar = new Set<string>();
  const segment = (a: Point, b: Point, onPlane: boolean) => {
    if (!lightness) {
      if (a[0] < 0 && b[0] < 0) return;
      if (a[0] < 0 || b[0] < 0) {
        const negative = a[0] < 0 ? a : b;
        negative[1] = a[1] + ((b[1] - a[1]) * a[0]) / (a[0] - b[0]);
        negative[0] = 0;
      }
    }
    // A flattened LUT may map many independent vertices to a single
    // contact or shared edge. Deduplicate after clipping so the same
    // geometry is painted once, regardless of the order of its endpoints.
    if (onPlane) {
      const reversed = a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
      const key = reversed ? `${b}/${a}` : `${a}/${b}`;
      if (planar.has(key)) return;
      planar.add(key);
    }
    lines.push([a, b]);
  };
  const triangle = (i: number, j: number, k: number) => {
    // Most triangles lie wholly on one side. Equality must fall through
    // for the tangent and coplanar cases below.
    const di = vertices[i][2],
      dj = vertices[j][2],
      dk = vertices[k][2];
    if (Math.min(di, dj, dk) > 0 || Math.max(di, dj, dk) < 0) return;
    const points = [vertices[i], vertices[j], vertices[k]];
    if (points.some((p) => !p.every(Number.isFinite))) return;
    const cuts: Point[] = [];
    let onPlane = 0;
    for (let edge = 0; edge < 3; edge++) {
      const a = points[edge];
      const b = points[(edge + 1) % 3];
      if (a[2] === 0) {
        onPlane++;
        cuts.push([a[0], a[1]]);
      } else if (a[2] * b[2] < 0) {
        const t = a[2] / (a[2] - b[2]);
        cuts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    // A tangent plane can meet the most saturated primary at a single
    // vertex. Keep it once, even when several adjacent faces touch it.
    if (cuts.length === 1) segment(cuts[0], cuts[0], true);
    if (cuts.length === 2) segment(cuts[0], cuts[1], onPlane === 2);
    if (cuts.length === 3) {
      // A Look may flatten a whole triangle onto the plane. Clip each
      // edge independently so clipping one edge cannot move the next.
      for (let edge = 0; edge < 3; edge++)
        segment([...cuts[edge]], [...cuts[(edge + 1) % 3]], true);
    }
  };
  const n = state.density;
  for (const [u, v, w] of [
    [n * n, n, 1],
    [n, 1, n * n],
    [1, n * n, n],
  ]) {
    for (const base of [0, w * (n - 1)]) {
      for (let i = 0; i < n - 1; i++) {
        for (let j = 0; j < n - 1; j++) {
          const p = base + i * u + j * v;
          triangle(p, p + u, p + u + v);
          triangle(p, p + v, p + u + v);
        }
      }
    }
  }
  return lines;
}

export function volumeSection(state: LabState, selection: () => Vec3) {
  const mode = el(
    'select',
    { 'aria-label': '色域切片' },
    el('option', { value: 'off' }, '关闭'),
    el('option', { value: 'lightness' }, '固定明度'),
    el('option', { value: 'hue' }, '固定色相'),
  );
  const lightness = slider(
    'slice-l',
    'Oklab 明度 L',
    state.sliceL,
    0,
    1,
    'any',
    (value) => {
      state.sliceL = value;
      chart?.redraw();
    },
    (n) => n.toFixed(5),
  );
  const hue = slider(
    'slice-h',
    'Oklab 色相 h',
    state.sliceHue,
    0,
    360,
    'any',
    (value) => {
      state.sliceHue = value;
      chart?.redraw();
    },
    (n) => Number(n.toFixed(3)) + '°',
  );
  // A continuous range preserves an exact sample. Keep fine keyboard
  // adjustments instead of the browser's default 1% step for step="any".
  for (const [control, step] of [
    [lightness, 0.001],
    [hue, 1],
  ] as const) {
    control.input.addEventListener('keydown', (event) => {
      const decrease = event.key === 'ArrowLeft' || event.key === 'ArrowDown';
      if (!decrease && event.key !== 'ArrowRight' && event.key !== 'ArrowUp')
        return;
      event.preventDefault();
      control.input.valueAsNumber += decrease ? -step : step;
      control.input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  const host = el('div', { class: 'section-plot' });
  const status = el('p', { class: 'inspector-hint', role: 'status' });
  const through = button(
    '取当前源色',
    () => {
      const [l, a, b] = convertColor(
        selection(),
        getTarget('oklab')!,
        'xyz-d65',
      );
      if (state.slice === 'lightness') {
        if (l < -1e-7 || l > 1 + 1e-7) {
          status.textContent = '该样本在 L = 0–1 范围外。';
          return;
        }
        state.sliceL = clamp(l);
        lightness.set(state.sliceL);
      } else {
        if (Math.hypot(a, b) < 1e-6) {
          status.textContent = '中性色没有可用色相，请选择有色样本。';
          return;
        }
        state.sliceHue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
        hue.set(state.sliceHue);
      }
      chart?.redraw();
    },
    { class: 'button' },
  );
  const panel = el(
    'section',
    { class: 'volume-section', hidden: true, 'aria-label': 'Oklab 二维切片' },
    host,
    el(
      'div',
      { class: 'section-controls' },
      el('strong', {}, 'Oklab · D65'),
      lightness.element,
      hue.element,
      through,
      status,
      el(
        'p',
        { class: 'inspector-hint' },
        '灰线为源，彩线为解码终点或当前强度的输出。按完整网格六面三角形线性插值，独立于三维筛选。折叠与内部极值可能使截线偏离实际边界。',
      ),
    ),
  );
  let chart: ReturnType<typeof createCanvas> | undefined;
  let source: Vec3[] = [];
  let target: Vec3[] = [];
  function paint(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const fixedL = state.slice === 'lightness';
    const input = sectionLines(source, state);
    const output = sectionLines(target, state);
    const points = [...input, ...output].flat();
    const extent = Math.max(
      0.4,
      ...points.flatMap(([x, y]) =>
        fixedL ? [Math.abs(x), Math.abs(y)] : [x],
      ),
    );
    const minY = fixedL ? -extent : Math.min(0, ...points.map((p) => p[1]));
    const maxY = fixedL ? extent : Math.max(1, ...points.map((p) => p[1]));
    const f = frame(
      width,
      height,
      [fixedL ? -extent : 0, extent],
      [minY, maxY],
      { left: 48, right: 24, top: 18, bottom: 42 },
      fixedL,
    );
    const horizontal = sectionTicks(f.x);
    const vertical = sectionTicks(f.y);
    axes(ctx, f, {
      xTicks: horizontal.values,
      yTicks: vertical.values,
      xFormat: horizontal.format,
      yFormat: vertical.format,
      xLabel: fixedL ? 'a' : 'C',
      yLabel: fixedL ? 'b' : 'L',
    });
    ctx.save();
    const h = (state.sliceHue * Math.PI) / 180;
    const stroke = (lines: Segment[], isSource: boolean) => {
      ctx.lineWidth = isSource ? 4 : 2;
      ctx.lineCap = 'round';
      for (const [a, b] of lines) {
        const x = (a[0] + b[0]) / 2;
        const y = (a[1] + b[1]) / 2;
        const lab: Vec3 = fixedL
          ? [state.sliceL, x, y]
          : [y, x * Math.cos(h), x * Math.sin(h)];
        ctx.strokeStyle = isSource
          ? '#bdbdbd'
          : cssColor(convertColor(lab, getTarget('srgb')!, 'oklab'));
        ctx.beginPath();
        if (a[0] === b[0] && a[1] === b[1]) {
          // Canvas does not reliably stroke a zero-length path.
          ctx.fillStyle = ctx.strokeStyle;
          ctx.arc(f.sx(x), f.sy(y), ctx.lineWidth / 2, 0, 2 * Math.PI);
          ctx.fill();
        } else {
          ctx.moveTo(f.sx(a[0]), f.sy(a[1]));
          ctx.lineTo(f.sx(b[0]), f.sy(b[1]));
          ctx.stroke();
        }
      }
    };
    stroke(input, true);
    stroke(output, false);
    ctx.restore();
    if (!points.length)
      label(ctx, '当前平面无截线', width / 2, height / 2, '#efefef', 'center');
    const range = (lines: Segment[]) => {
      if (!lines.length) return '无截线';
      const c = Math.max(
        ...lines.flat().map(([x, y]) => (fixedL ? Math.hypot(x, y) : x)),
      );
      return c.toFixed(4);
    };
    status.textContent = `截线最大 C · 源 ${range(input)} / 输出 ${target.length ? range(output) : '待配置'}`;
  }
  function update(input: Vec3[], output: Vec3[]) {
    mode.value = state.slice;
    panel.hidden = state.slice === 'off';
    if (panel.hidden) {
      // The host may be reused at a different lattice density after a figure change.
      chart?.destroy();
      chart = undefined;
      host.replaceChildren();
      return;
    }
    lightness.element.hidden = state.slice !== 'lightness';
    hue.element.hidden = state.slice !== 'hue';
    // Keep the exact plane in state even if a browser rounds a range value.
    lightness.set(state.sliceL);
    hue.set(state.sliceHue);
    source = oklabSamples(input);
    target = oklabSamples(output);
    chart ??= createCanvas(
      host,
      paint,
      'Oklab 色域切片，灰线表示输入，彩线表示输出',
    );
    chart.redraw();
  }
  return { mode, panel, update, destroy: () => chart?.destroy() };
}
