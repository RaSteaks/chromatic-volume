import { decodeCamera, encodeCamera } from '../camera-transfers';
import { encodeTransfer } from '../color-management';
import type { Reading } from '../presentation';
import { button, el, slider, toggle } from '../dom';
import { aces2, aces2SrgbCode } from '../science/aces2';
import { agx, hable, reinhard } from '../science/tonemap';
import {
  acescctDecode,
  acescctEncode,
  davinciDecode,
  davinciEncode,
  hlgEncode,
  HLG_REFERENCE_WHITE,
  pqEncode,
} from '../science/transfer';
import type { FigureContext, FigureDef, FigureGroup } from './page';
import {
  axes,
  chartFont,
  codeRanges,
  codeSpan,
  codeValue,
  createCanvas,
  css,
  formatReadout,
  frame,
  INK,
  label,
  labelFont,
  playback,
  polyline,
  axisProbe,
  rangeLabel,
  readoutTable,
  segmented,
  select,
  SERIES,
  step,
  ticks,
  type CodeRange,
  type Frame,
} from './plot';

interface Curve {
  id: string;
  name: string;
  color: string;
  dash?: number[];
  /** Exposure at the nominal signal peak, independent of the code-range display. */
  extrapolateAfter?: number;
  /** A production grey card can sit at a different input on a display-light curve. */
  grayCard?: { input: number; label: string };
  /** Display-linear Y relative to a 100 cd/m² white, for tone maps only. */
  light?: (x: number) => number;
  value: (x: number) => number;
}
function marker(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  x: number,
  text: string,
) {
  if (x < f.x[0] || x > f.x[1]) return;
  ctx.save();
  ctx.strokeStyle = '#ffffff50';
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.moveTo(f.sx(x), f.top);
  ctx.lineTo(f.sx(x), f.top + f.height);
  ctx.stroke();
  ctx.restore();
  // Keep both reference labels outside the data, including where extrapolated
  // transfer curves pass through the top of a narrow chart.
  const size = chartFont(f.width, 11);
  ctx.save();
  ctx.font = labelFont(size);
  const required = ctx.measureText(text).width + 5;
  ctx.restore();
  const px = f.sx(x);
  // Keep the grey and white labels on opposite sides of their lines.
  const before =
    px + required > f.left + f.width || (x < 0 && px - required >= f.left);
  label(
    ctx,
    text,
    px + (before ? -4 : 4),
    f.top - 12,
    INK.text,
    before ? 'right' : 'left',
    size,
  );
}
interface Summary<C extends Curve> {
  title: string;
  head: string[];
  row: (curve: C, code: (signal: number) => number, peakEv: number) => string[];
  note?: (curves: C[], code: (signal: number) => number) => string;
}
const BITS = 10;
const gridPerEV = 100;
const cursorStride = 5;
const exposureStep = cursorStride / gridPerEV;
type Plane = 'signal' | 'slope';

/** Hundredth-stop indices make every selectable EV an exact plot vertex.
 * The same samples also drive the live values, strip, peak search and CSV.
 * Only a non-grid nominal boundary is inserted in the display paths. */
export function curveTrace(
  curve: Curve,
  range: [number, number],
  linear: (ev: number) => number,
) {
  const signal = (ev: number) => curve.value(linear(ev));
  const measure = (ev: number) => ({
    ev,
    signal: signal(ev),
    slope: (signal(ev + 0.01) - signal(ev - 0.01)) / 0.02,
    extrapolated:
      curve.extrapolateAfter !== undefined && ev > curve.extrapolateAfter,
  });
  const steps = (range[1] - range[0]) * gridPerEV;
  const points = Array.from({ length: steps + 1 }, (_, i) =>
    measure((range[0] * gridPerEV + i) / gridPerEV),
  );
  const samples = points.filter((_, i) => i % cursorStride === 0);
  const end = curve.extrapolateAfter;
  const drawn = points.slice();
  if (end !== undefined && end > range[0] && end < range[1]) {
    const index = drawn.findIndex((p) => p.ev >= end);
    if (drawn[index].ev !== end) drawn.splice(index, 0, measure(end));
  }
  const peak = drawn.reduce((a, b) => (a.slope >= b.slope ? a : b));
  const minSlope = Math.min(...drawn.map((p) => p.slope));
  const path = (plane: Plane) => {
    const vertices = drawn.map((point): [number, number] => [
      point.ev,
      point[plane],
    ]);
    const split = drawn.findIndex((p) => p.extrapolated);
    if (split < 0) return { solid: vertices, dashed: [] };
    return {
      solid: vertices.slice(0, split),
      dashed: vertices.slice(Math.max(0, split - 1)),
    };
  };
  return {
    samples,
    points,
    peak,
    minSlope,
    peakInDomain: Math.max(
      ...drawn.filter((p) => !p.extrapolated).map((p) => p.slope),
    ),
    signal: path('signal'),
    slope: path('slope'),
  };
}

function curveFigure<C extends Curve>(options: {
  curves: C[];
  x: [number, number];
  /** Exposure in stops → linear value fed to each curve. */
  linear: (stops: number) => number;
  evReference: 'scene_gray_0.18' | 'reference_white';
  xLabel: string;
  yLabel: string;
  signalTop?: number;
  markers: [number, string][];
  strips?: boolean;
  webCurves?: C[];
  initial: number;
  summary: Summary<C>;
  /** Null omits the extra line. An empty string reserves it outside its valid domain. */
  extra?: (curve: C, stops: number, range: CodeRange) => string | null;
}) {
  return ({
    host,
    controls,
    readout,
    measure,
    describePlate,
    provideCsv,
  }: FigureContext) => {
    const primary = options.curves
      .filter((c) => c.id !== 'srgb')
      .map((c) => c.id);
    const visible = new Set(primary);
    let display: 'bt1886' | 'srgb' = 'bt1886';
    const encodingName = () => (display === 'bt1886' ? 'BT.1886' : 'sRGB');
    const sampleIndex = (ev: number) =>
      Math.round((ev - options.x[0]) / exposureStep);
    let index = sampleIndex(options.initial);
    const signalTop = options.signalTop ?? 1.05;
    let range: CodeRange = 'full';
    let view: Plane = 'signal';
    let nominal = false;
    let focus = '';
    let anchor: number | null = null;
    let windowEV: [number, number] | null = null;
    const difference = el('div', {
      class: 'curve-difference readout-list',
      hidden: true,
    });
    let lastFrame: Frame | undefined;
    const table = el('div', { class: 'curve-table' });
    const summary = el('div', { class: 'readout-list' });
    readout.append(table, difference, summary);
    const exposureLabel = el('strong', {});
    const rangeHeading = el('span', { class: 'curve-head' });
    const rows = options.curves.map((curve, i) => {
      const symbol = ['●', '▲', '■', '◆', '✚', '✕', '▼', '⬟', '★'][i];
      const value = el('code', {});
      const detail = document.createTextNode('');
      const extra = el('span', { class: 'curve-extra', hidden: true });
      const element = el(
        'span',
        {},
        el('i', {
          style: `color:${curve.color}`,
          'data-symbol': symbol,
          'aria-hidden': 'true',
        }),
        curve.name,
        value,
        el('small', {}, detail, ' ', extra),
      );
      const trace = curveTrace(curve, options.x, options.linear);
      // Strips show the display's light, independent of the selected code
      // representation. A BT.1886 signal cannot be painted as a CSS code.
      const strip = curve.light
        ? trace.points.map((p) => {
            const gray = encodeTransfer(
              curve.light!(options.linear(p.ev)),
              'srgb',
            );
            return css([gray, gray, gray]);
          })
        : [];
      const key = button(
        symbol + ' ' + curve.name,
        () => {
          focus = focus === curve.id ? '' : curve.id;
          highlight.querySelector('select')!.value = focus;
          update();
        },
        { class: 'legend-key' },
      );
      key.style.setProperty('--curve', curve.color);
      return {
        curve,
        value,
        detail,
        extra,
        element,
        trace,
        strip,
        symbol,
        key,
      };
    });
    const visibleRows = () => rows.filter((row) => visible.has(row.curve.id));
    const exposure = () => rows[0].trace.samples[index].ev;
    const anchorEV = () =>
      anchor === null ? null : rows[0].trace.samples[anchor].ev;
    const xWindow = () => windowEV ?? options.x;
    const domain = () => {
      const items = [
        xWindow().join(' 至 ') + ' EV',
        view === 'slope' ? '信号 / 档' : '编码信号',
        rangeLabel(BITS, range),
      ];
      if (options.strips)
        items.push('Rec.709 · ' + encodingName() + ' · 100 cd/m²');
      if (!options.strips) items.push(nominal ? '仅标称段' : '含外推');
      return items.join(' · ');
    };
    // Zoom holds still while the pointer moves. Only crossing a boundary
    // with the slider or keyboard pans to the next four-stop window.
    function zoomToCursor() {
      const left = Math.max(
        options.x[0],
        Math.min(options.x[1] - 4, Math.round(exposure() * 2) / 2 - 2),
      );
      windowEV = [left, left + 4];
    }
    const plot = createCanvas(
      host,
      (ctx, width, height) => {
        // Paint the focused curve last so a crossing cannot obscure it.
        const shown = visibleRows();
        const drawingOrder = focus
          ? [
              ...shown.filter((r) => r.curve.id !== focus),
              ...shown.filter((r) => r.curve.id === focus),
            ]
          : shown;
        const xRange = xWindow();
        const stripHeight = options.strips ? 14 : 0;
        const stripBlock = options.strips
          ? shown.length * (stripHeight + 4) + 10
          : 0;
        const top =
          view === 'signal'
            ? nominal
              ? 1.05
              : signalTop
            : Math.max(
                0.1,
                ...shown.map(({ trace }) =>
                  nominal ? trace.peakInDomain : trace.peak.slope,
                ),
              ) * 1.1;
        const bottom =
          view === 'signal'
            ? 0
            : Math.min(0, ...shown.map((row) => row.trace.minSlope));
        let left = chartFont(width) > 12 ? 70 : 56;
        if (options.strips) {
          ctx.save();
          ctx.font = labelFont(11);
          for (const { curve } of shown) {
            left = Math.max(
              left,
              Math.ceil(ctx.measureText(curve.name).width) + 12,
            );
          }
          ctx.restore();
        }
        const f = frame(width, height - stripBlock, xRange, [bottom, top], {
          left,
          right: 20,
          top: 24,
          bottom: 46,
        });
        if (ctx.canvas === plot.canvas) lastFrame = f;
        let yStep = top > 0.5 ? 0.1 : 0.05;
        if (view === 'signal' && top > 1.1) yStep = 0.2;
        if (view === 'slope' && top > 2) yStep = Math.ceil(top / 10);
        // Keep every one-stop gridline even when only alternate labels fit.
        const compactTicks = f.sx(1) - f.sx(0) < 24;
        axes(ctx, f, {
          xTicks: ticks(...xRange, windowEV ? 0.5 : 1),
          yTicks: ticks(bottom, top, yStep),
          xLabel: options.xLabel,
          shortXLabel: options.strips
            ? '相对中灰的场景曝光 / EV'
            : '相对各自参考白 / EV',
          yLabel:
            view === 'slope'
              ? '斜率（信号 / 档）'
              : options.strips
                ? '显示值（' + encodingName() + '）'
                : options.yLabel,
          xFormat: (v) => {
            if (compactTicks && v % 2 !== 0) return '';
            return v > 0 ? `+${v}` : String(v);
          },
          yFormat: (v) => v.toFixed(view === 'signal' ? 1 : 2),
        });
        for (const [x, text] of options.markers) marker(ctx, f, x, text);
        for (const { curve, trace, symbol } of drawingOrder) {
          const path = trace[view];
          const active = curve.id === focus;
          ctx.save();
          if (focus && !active) ctx.globalAlpha = 0.52;
          polyline(
            ctx,
            f,
            path.solid,
            curve.color,
            active ? 3.2 : 2,
            curve.dash,
          );
          if (!nominal && path.dashed.length)
            polyline(
              ctx,
              f,
              path.dashed,
              curve.color,
              active ? 3.2 : 2,
              [5, 4],
            );
          const point = trace.samples[index];
          if (
            !(nominal && point.extrapolated) &&
            point[view] >= bottom &&
            point[view] <= top
          ) {
            const x = f.sx(point.ev),
              y = f.sy(point[view]);
            ctx.font = labelFont(chartFont(width, active ? 17 : 12));
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 2;
            ctx.strokeStyle = INK.canvas;
            ctx.strokeText(symbol, x, y);
            ctx.fillStyle = curve.color;
            ctx.fillText(symbol, x, y);
          }
          ctx.restore();
        }
        const anchorStop = anchorEV();
        if (
          anchorStop !== null &&
          anchorStop >= f.x[0] &&
          anchorStop <= f.x[1]
        ) {
          const x = f.sx(anchorStop);
          ctx.save();
          ctx.strokeStyle = '#ffdb90';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(x, f.top);
          ctx.lineTo(x, f.top + f.height);
          ctx.stroke();
          label(
            ctx,
            'A',
            x > f.left + f.width - 18 ? x - 15 : x + 4,
            f.top + 11,
            '#ffdb90',
          );
          ctx.restore();
        }
        const active = shown.find((row) => row.curve.id === focus);
        if (active) {
          const { curve, trace, symbol } = active;
          const point = trace.samples[index];
          const value = point.extrapolated ? ' · 外推' : '';
          const text = symbol + ' ' + curve.name + value;
          ctx.save();
          const size = chartFont(width);
          ctx.font = labelFont(size);
          const w = ctx.measureText(text).width + 16;
          const x =
            f.left + (exposure() > (f.x[0] + f.x[1]) / 2 ? 6 : f.width - w - 6);
          const y = f.top + 22;
          ctx.fillStyle = '#101010ed';
          ctx.fillRect(x, y, w, size + 10);
          label(
            ctx,
            text,
            x + 8,
            y + (size + 10) / 2,
            curve.color,
            'left',
            size,
          );
          ctx.restore();
        }
        // One annotated square marks the display-referred grey card. A full
        // vertical marker here would imply the same exposure for every curve.
        if (view === 'signal') {
          for (const { curve: c } of shown) {
            if (!c.grayCard) continue;
            const x = f.sx(Math.log2(c.grayCard.input));
            if (x < f.left || x > f.left + f.width) continue;
            const y = f.sy(c.value(c.grayCard.input));
            ctx.strokeStyle = INK.bright;
            ctx.lineWidth = 2;
            ctx.strokeRect(x - 4, y - 4, 8, 8);
            const alignLeft = x < f.left + 65;
            label(
              ctx,
              c.grayCard.label,
              x + (alignLeft ? 7 : -7),
              y - 10,
              INK.bright,
              alignLeft ? 'left' : 'right',
            );
          }
        }
        ctx.strokeStyle = INK.bright;
        ctx.beginPath();
        ctx.moveTo(f.sx(exposure()), f.top);
        ctx.lineTo(f.sx(exposure()), f.top + f.height);
        ctx.stroke();
        if (options.strips) {
          let y = f.top + f.height + 46;
          for (const { curve: c, trace, strip } of shown) {
            // Assign each device pixel to its nearest plotted sample. Rounding
            // shared edges once avoids the old left-biased 0.1 EV blocks.
            const scale = ctx.getTransform().a;
            let start = Math.round(f.left * scale);
            for (const [i, p] of trace.points.entries()) {
              const end = Math.round(
                f.sx(Math.min(xRange[1], p.ev + 0.005)) * scale,
              );
              if (end <= start) continue;
              ctx.fillStyle = strip[i];
              ctx.fillRect(
                start / scale,
                y,
                (end - start) / scale,
                stripHeight,
              );
              start = end;
            }
            label(
              ctx,
              c.name,
              f.left - 6,
              y + stripHeight / 2,
              c.color,
              'right',
              11,
            );
            y += stripHeight + 4;
          }
        }
        plot.canvas.dataset.curves = String(shown.length);
        plot.canvas.dataset.view = view;
        plot.canvas.dataset.focus = focus;
        plot.canvas.setAttribute(
          'aria-description',
          domain() + '。方向键每次移动 0.05 EV。',
        );
      },
      `${options.yLabel}曲线取样`,
    );
    const code = (signal: number) => codeValue(signal, BITS, range);
    function delta(trace: ReturnType<typeof curveTrace>) {
      if (anchor === null) return null;
      const a = trace.samples[anchor],
        b = trace.samples[index];
      return {
        ev: b.ev - a.ev,
        signal: b.signal - a.signal,
        slope: b.slope - a.slope,
        code:
          a.extrapolated || b.extrapolated
            ? null
            : code(b.signal) - code(a.signal),
      };
    }
    describePlate(() => ({
      legend: visibleRows().map(({ symbol, curve }) => ({
        text: symbol + ' ' + curve.name,
        color: curve.color,
      })),
      notes:
        domain() +
        '。' +
        (anchor === null ? '' : '白色竖线为 B，黄色虚线为 A，差值取 B − A。'),
    }));
    const exportButton = provideCsv(
      '按 0.05 EV 导出已勾选曲线的信号、斜率和 10-bit 码值',
      () =>
        visibleRows().flatMap(({ curve, trace }) =>
          trace.samples.map((point, i) => {
            const input = options.linear(point.ev);
            const pair = i === index ? delta(trace) : null;
            return {
              curve: curve.name,
              display_encoding: options.strips ? encodingName() : null,
              display_y_cd_m2: curve.light ? curve.light(input) * 100 : null,
              selected: i === index,
              ev: point.ev,
              ev_reference: options.evReference,
              linear_input: input,
              pq_cd_m2: curve.id === 'pq' ? input * HDR_REFERENCE_WHITE : null,
              hlg_scene_light:
                curve.id === 'hlg' ? input * HLG_REFERENCE_WHITE : null,
              signal: point.signal,
              slope_per_ev: point.slope,
              extrapolated: point.extrapolated,
              range,
              code_10bit: point.extrapolated ? null : code(point.signal),
              code_slope_per_ev: point.extrapolated
                ? null
                : point.slope * codeSpan(BITS, range),
              native_code_10bit:
                !point.extrapolated && ['slog3', 'logc4'].includes(curve.id)
                  ? codeValue(point.signal, BITS, 'full')
                  : null,
              vertical_axis: view,
              focused: curve.id === focus,
              in_view_window:
                point.ev >= xWindow()[0] && point.ev <= xWindow()[1],
              nominal_only: nominal,
              cursor_a: anchor === i,
              cursor_a_ev: anchorEV(),
              b_minus_a_ev: pair?.ev ?? null,
              b_minus_a_signal: pair?.signal ?? null,
              b_minus_a_slope_per_ev: pair?.slope ?? null,
              b_minus_a_code_10bit: pair?.code ?? null,
            };
          }),
        ),
      () => play.pause(),
    );
    // Codes, slope peaks and headroom depend on the visible curves and the
    // code range, not on the cursor: recompute them only when those change.
    const updateSummary = () => {
      const shown = visibleRows();
      if (!visible.has(focus)) focus = '';
      const picker = highlight.querySelector('select')!;
      picker.value = focus;
      for (const option of picker.options)
        option.disabled = !!option.value && !visible.has(option.value);
      picker.disabled = !shown.length;
      if (families) {
        const choice = groups.find(
          (group) =>
            group.ids.length === visible.size &&
            group.ids.every((id) => visible.has(id)),
        );
        families.querySelector('select')!.value = choice?.id ?? 'custom';
      }
      for (const { curve } of rows)
        boxes.get(curve.id)!.checked = visible.has(curve.id);
      for (const row of rows) row.key.hidden = !visible.has(row.curve.id);
      exportButton.disabled = !shown.length;
      table.replaceChildren(
        exposureLabel,
        rangeHeading,
        ...shown.map((row) => row.element),
      );
      summary.replaceChildren(
        el('strong', {}, options.summary.title),
        readoutTable(
          ['', ...options.summary.head],
          shown.map(({ curve, trace }) => [
            curve.name,
            ...options.summary.row(curve, code, trace.peak.ev),
          ]),
        ),
      );
      const note = options.summary.note?.(
        shown.map((r) => r.curve),
        code,
      );
      if (note) summary.append(el('span', { class: 'muted' }, note));
    };
    const update = () => {
      const span = codeSpan(BITS, range);
      const ev = exposure();
      if (windowEV && (ev < windowEV[0] || ev > windowEV[1])) zoomToCursor();
      const shown = visibleRows();
      const stops = (v: number) => formatReadout(v, 2, true) + ' EV';
      const active = shown.find((r) => r.curve.id === focus);
      const unit = view === 'signal' ? '信号' : '信号/档';
      const read = (row: (typeof rows)[number]): Reading => {
        const point = row.trace.samples[index];
        return [
          row.symbol +
            ' ' +
            row.curve.name +
            ' · ' +
            unit +
            (point.extrapolated ? ' · 外推' : ''),
          formatReadout(point[view]),
        ];
      };
      const fixed = anchorEV();
      difference.hidden = fixed === null || !shown.length;
      if (!shown.length)
        measure(['曝光', stops(ev)], ['可见曲线', '请勾选曲线']);
      else if (fixed !== null) {
        const current = active ?? shown[0];
        const pair = delta(current.trace)!;
        const signed = (v: number) => formatReadout(v, 4, true);
        measure(
          ['游标 A', stops(fixed)],
          ['游标 B', stops(ev)],
          read(current),
          [current.curve.name + ' · B − A', signed(pair[view])],
        );
        difference.replaceChildren(
          el('strong', {}, `B − A · ${stops(pair.ev)}`),
          el(
            'span',
            {},
            `A ${stops(fixed)}${fixed < xWindow()[0] || fixed > xWindow()[1] ? '（图外）' : ''}　B ${stops(ev)}`,
          ),
          readoutTable(
            ['', 'Δ信号', 'Δ斜率', 'Δ码值'],
            shown.map(({ curve, trace }) => {
              const d = delta(trace)!;
              return [
                curve.name,
                signed(d.signal),
                signed(d.slope),
                d.code === null ? '—' : formatReadout(d.code, 0, true),
              ];
            }),
          ),
          el(
            'p',
            { class: 'step-note' },
            'Δ斜率以信号/档计。任一端为外推时省略码值差。',
          ),
        );
      } else if (active) {
        const point = active.trace.samples[index];
        measure(
          ['曝光', stops(ev)],
          read(active),
          [
            rangeLabel(BITS, range),
            point.extrapolated ? '外推' : String(code(point.signal)),
          ],
          [
            view === 'signal' ? '信号/档' : '信号',
            formatReadout(view === 'signal' ? point.slope : point.signal),
          ],
        );
      } else {
        // One SDR signal, one display-referred HDR signal and one camera log
        // are more informative than three coincident whites on the full chart.
        const compact =
          shown.length >= 8
            ? shown.filter((r) =>
                ['rec709', 'pq', 'slog3'].includes(r.curve.id),
              )
            : shown.slice(0, 3);
        measure(['曝光', stops(ev)], ...compact.map(read));
      }
      probe.set(
        ev,
        exposureStep,
        ...options.x,
        `${formatReadout(ev, 2, true)} EV`,
      );
      exposureLabel.textContent = `${formatReadout(ev, 2, true)} 档 · 线性 ${options.linear(ev).toPrecision(4)}`;
      rangeHeading.textContent = `${options.strips ? encodingName() + ' · ' : ''}码值 ${rangeLabel(BITS, range)} · ${view === 'slope' ? '斜率' : '信号'}`;
      for (const row of shown) {
        row.element.classList.toggle('focused', row.curve.id === focus);
        row.key.setAttribute('aria-pressed', String(row.curve.id === focus));
        const point = row.trace.samples[index];
        const signal = formatReadout(point.signal);
        const slope = `${formatReadout(point.slope)} 信号/档`;
        const scaled = `${formatReadout(point.slope * span, 1)} 码值/档`;
        if (view === 'signal') {
          row.value.textContent = signal;
          row.detail.data = point.extrapolated
            ? `公式外推 · ${slope}${nominal || point.signal > signalTop ? ' · 图外' : ''}`
            : `码值 ${code(point.signal)} · ${scaled}`;
        } else {
          row.value.textContent = slope;
          row.detail.data = point.extrapolated
            ? `公式外推 · 信号 ${signal}${nominal ? ' · 图外' : ''}`
            : `码值 ${code(point.signal)} · ${scaled}`;
        }
        const extra = row.curve.light
          ? `显示 Y ${formatReadout(100 * row.curve.light(options.linear(ev)), 4)} cd/m²`
          : options.extra?.(row.curve, ev, range);
        row.extra.hidden = extra == null;
        row.extra.textContent = extra ?? '';
      }
      plot.redraw();
    };
    const play = playback({
      id: 'exposure',
      label: '曝光游标',
      min: options.x[0],
      max: options.x[1],
      step: exposureStep,
      value: options.initial,
      speed: 2.2,
      bounce: true,
      format: (v) => formatReadout(v, 2, true),
      onChange: (v) => {
        index = sampleIndex(v);
        update();
      },
    });
    const probe = axisProbe(
      plot.canvas,
      () => lastFrame,
      (ev) => {
        play.pause();
        play.set(ev);
      },
    );
    const pin = button(
      '固定游标 A',
      () => {
        play.pause();
        anchor = anchor === null ? index : null;
        pin.textContent = anchor === null ? '固定游标 A' : '取消游标 A';
        pin.setAttribute('aria-pressed', String(anchor !== null));
        update();
      },
      { class: 'button subtle' },
    );
    const zoom = button(
      '局部放大',
      () => {
        play.pause();
        if (windowEV) windowEV = null;
        else zoomToCursor();
        zoom.setAttribute('aria-pressed', String(!!windowEV));
        zoom.title = windowEV ? '恢复全档范围' : '查看游标附近的 4 EV';
        update();
      },
      { class: 'button subtle' },
    );
    zoom.title = '查看游标附近的 4 EV';
    const groups = [
      { id: 'film', name: '影视', ids: primary },
      { id: 'all', name: '全部', ids: options.curves.map((c) => c.id) },
      { id: 'sdr', name: 'SDR', ids: ['srgb', 'rec709', 'gamma24'] },
      { id: 'hdr', name: 'HDR', ids: ['pq', 'hlg'] },
      { id: 'log', name: 'Log', ids: ['logc4', 'slog3', 'di', 'acescct'] },
    ];
    const boxes = new Map<string, HTMLInputElement>();
    const families = options.strips
      ? null
      : select(
          '曲线组',
          [...groups, { id: 'custom', name: '自选' }],
          'film',
          (id) => {
            const group = groups.find((g) => g.id === id);
            if (!group) return;
            visible.clear();
            group.ids.forEach((i) => visible.add(i));
            focus = '';
            updateSummary();
            update();
          },
        );
    const custom = families?.querySelector('option[value="custom"]');
    if (custom) custom.setAttribute('disabled', '');
    const highlight = select(
      '突出曲线',
      [{ id: '', name: '无' }, ...options.curves],
      focus,
      (id) => {
        focus = id;
        updateSummary();
        update();
      },
    );
    const legend = el(
      'div',
      { class: 'curve-legend', 'aria-label': '曲线图例', role: 'group' },
      ...rows.map((row) => row.key),
    );
    host.before(legend);
    const quicker = step(
      '',
      families,
      options.webCurves
        ? segmented(
            '显示编码',
            [
              { id: 'bt1886', name: 'BT.1886' },
              { id: 'srgb', name: 'sRGB' },
            ] as const,
            display,
            (id) => {
              display = id;
              const curves =
                display === 'bt1886' ? options.curves : options.webCurves!;
              for (const [i, row] of rows.entries()) {
                row.curve = curves[i];
                row.trace = curveTrace(row.curve, options.x, options.linear);
              }
              updateSummary();
              update();
            },
          )
        : null,
      highlight,
      options.strips
        ? null
        : segmented(
            '曲线范围',
            [
              { id: 'all', name: '含外推' },
              { id: 'nominal', name: '标称范围' },
            ] as const,
            'all',
            (id) => {
              nominal = id === 'nominal';
              update();
            },
          ),
    );
    quicker.classList.add('present-control');
    controls.append(
      step('', play.element, pin, zoom),
      quicker,
      step(
        '曲线',
        el(
          'div',
          { class: 'curve-toggles' },
          ...rows.map(({ curve: c, symbol }) => {
            const item = toggle(`curve-${c.id}`, c.name, true, (on) => {
              if (on) visible.add(c.id);
              else visible.delete(c.id);
              updateSummary();
              update();
            });
            boxes.set(c.id, item.querySelector('input')!);
            item.lastElementChild?.prepend(
              el('i', {
                class: 'curve-chip',
                style: `color:${c.color}`,
                'data-symbol': symbol,
                'aria-hidden': 'true',
              }),
            );
            return item;
          }),
        ),
      ),
      step(
        '纵轴',
        segmented(
          '纵轴',
          [
            { id: 'signal', name: '信号' },
            { id: 'slope', name: '斜率' },
          ] as const,
          view,
          (v) => {
            view = v;
            update();
          },
        ),
      ),
      step(
        '码值范围',
        segmented('码值范围', codeRanges, range, (v) => {
          range = v;
          updateSummary();
          update();
        }),
      ),
    );
    updateSummary();
    update();
    return () => {
      legend.remove();
      probe.destroy();
      play.destroy();
      plot.destroy();
    };
  };
}

/** Stops above the 0-stop reference where a curve first reaches `level`. */
function headroom(value: (stops: number) => number, level: number, limit = 40) {
  if (value(0) >= level) return 0;
  if (value(limit) < level) return Infinity;
  let lo = 0,
    hi = limit;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (value(mid) >= level) hi = mid;
    else lo = mid;
  }
  return hi;
}
const stopsText = (v: number) =>
  Number.isFinite(v) ? formatReadout(v, 2, true) : '> 40';

const HDR_REFERENCE_WHITE = 203; // cd/m²; ITU-R BT.2408, Table 1
const PQ_GRAY_CARD = 26; // nominal display luminance of an 18% reflectance card
export const transferCurves = [
  {
    id: 'srgb',
    name: 'sRGB',
    color: SERIES[0],
    extrapolateAfter: 0,
    value: (x) => encodeTransfer(x, 'srgb'),
  },
  {
    id: 'rec709',
    name: 'Rec.709',
    color: SERIES[3],
    extrapolateAfter: 0,
    value: (x) => encodeTransfer(x, 'rec709'),
  },
  {
    id: 'gamma24',
    name: 'Gamma 2.4',
    color: '#d9d2c3',
    extrapolateAfter: 0,
    value: (x) => encodeTransfer(x, 'gamma24'),
  },
  {
    id: 'pq',
    name: 'PQ',
    color: SERIES[4],
    extrapolateAfter: Math.log2(10000 / HDR_REFERENCE_WHITE),
    grayCard: { input: PQ_GRAY_CARD / HDR_REFERENCE_WHITE, label: 'PQ 灰卡' },
    value: (x) => pqEncode(x * HDR_REFERENCE_WHITE),
  },
  {
    id: 'hlg',
    name: 'HLG',
    color: SERIES[5],
    extrapolateAfter: Math.log2(1 / HLG_REFERENCE_WHITE),
    value: (x) => hlgEncode(x * HLG_REFERENCE_WHITE),
  },
  {
    id: 'logc4',
    name: 'LogC4',
    color: SERIES[1],
    extrapolateAfter: Math.log2(decodeCamera(1, 'logc4')),
    value: (x) => encodeCamera(x, 'logc4'),
  },
  {
    id: 'slog3',
    name: 'S-Log3',
    color: SERIES[2],
    extrapolateAfter: Math.log2(decodeCamera(1, 'slog3')),
    value: (x) => encodeCamera(x, 'slog3'),
  },
  {
    id: 'di',
    name: 'DaVinci Intermediate',
    color: SERIES[6],
    extrapolateAfter: Math.log2(davinciDecode(1)),
    value: (x) => davinciEncode(x),
  },
  {
    id: 'acescct',
    name: 'ACEScct',
    color: SERIES[7],
    extrapolateAfter: Math.log2(acescctDecode(1)),
    value: acescctEncode,
  },
] satisfies (Curve & { extrapolateAfter: number })[];
const toneOperators = [
  {
    id: 'clip',
    name: '直接裁剪',
    color: '#8d8d8d',
    dash: [4, 4],
    light: (x: number) => Math.min(Math.max(x, 0), 1),
  },
  {
    id: 'reinhard',
    name: 'Reinhard',
    color: SERIES[3],
    light: reinhard,
  },
  {
    id: 'hable',
    name: 'Hable',
    color: SERIES[0],
    light: (x: number) => hable(x),
  },
  {
    id: 'aces',
    name: 'ACES 2.0',
    color: SERIES[4],
    light: (x: number) => aces2([x, x, x])[0],
  },
  {
    id: 'agx',
    name: 'Minimal AgX',
    color: SERIES[1],
    light: (x: number) => agx([x, x, x])[0],
  },
];
function displayCurves(encoding: 'bt1886' | 'srgb'): Curve[] {
  return toneOperators.map((operator) => ({
    ...operator,
    value(x) {
      const light = operator.light(x);
      if (encoding === 'srgb' && operator.id === 'aces')
        return aces2SrgbCode(light);
      return encodeTransfer(light, encoding);
    },
  }));
}
export const toneCurves = displayCurves('bt1886');
export const toneCurvesSrgb = displayCurves('srgb');

function hdCurve({ host, controls, readout, measure }: FigureContext) {
  let gamma = 0.65,
    dmax = 2.6;
  const dmin = 0.15;
  const density = (logH: number) => {
    const k = (4 * gamma) / (dmax - dmin);
    return dmin + (dmax - dmin) / (1 + Math.exp(-k * (logH + 1)));
  };
  const info = el('div', { class: 'readout-list' });
  readout.append(info);
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const f = frame(width, height, [-4, 2], [0, 3.2], {
        left: 56,
        right: 20,
        top: 24,
        bottom: 46,
      });
      const k = (4 * gamma) / (dmax - dmin);
      // Regions: curvature extremes of the logistic at k·(x − m) = ±1.317.
      const toeEnd = -1 - 1.317 / k,
        shoulderStart = -1 + 1.317 / k;
      const band = (from: number, to: number, color: string, text: string) => {
        const a = Math.max(from, -4),
          b = Math.min(to, 2);
        if (b <= a) return;
        ctx.fillStyle = color;
        ctx.fillRect(f.sx(a), f.top, f.sx(b) - f.sx(a), f.height);
        label(
          ctx,
          text,
          (f.sx(a) + f.sx(b)) / 2,
          f.top + 14,
          INK.text,
          'center',
          11,
        );
      };
      band(-4, toeEnd, '#7ea6e810', '趾部');
      band(toeEnd, shoulderStart, '#b6a0f410', '近直线部');
      band(shoulderStart, 2, '#f0b35e10', '肩部');
      axes(ctx, f, {
        xTicks: ticks(-4, 2, 1),
        yTicks: ticks(0, 3, 0.5),
        xLabel: 'log₁₀ 相对曝光量 H',
        yLabel: '密度 D',
        yFormat: (v) => v.toFixed(1),
      });
      polyline(
        ctx,
        f,
        [
          [-4, dmin],
          [2, dmin],
        ],
        '#ffffff40',
        1,
        [3, 4],
      );
      label(
        ctx,
        '片基 + 灰雾',
        f.left + 8,
        f.sy(dmin) - 9,
        INK.text,
        'left',
        11,
      );
      polyline(
        ctx,
        f,
        [
          [-4, dmax],
          [2, dmax],
        ],
        '#ffffff40',
        1,
        [3, 4],
      );
      label(ctx, '最大密度', f.left + 8, f.sy(dmax) - 9, INK.text, 'left', 11);
      const tangent = (x: number) => density(-1) + gamma * (x + 1);
      polyline(
        ctx,
        f,
        [
          [-2.4, tangent(-2.4)],
          [0.4, tangent(0.4)],
        ],
        '#ffffff60',
        1,
        [6, 4],
      );
      label(
        ctx,
        `拐点 γ = dD/d(log₁₀ H) = ${gamma.toFixed(2)}`,
        f.sx(-1),
        f.sy(density(-1)) - 16,
        INK.bright,
        'center',
        11,
      );
      polyline(
        ctx,
        f,
        Array.from({ length: 300 }, (_, i) => {
          const x = -4 + (6 * i) / 299;
          return [x, density(x)];
        }),
        SERIES[4],
        2.6,
      );
      plot.canvas.dataset.gamma = gamma.toFixed(2);
    },
    '胶片特性曲线示意',
  );
  const update = () => {
    measure(
      ['反差系数 γ', gamma.toFixed(2)],
      ['最低密度', dmin.toFixed(2)],
      ['最大密度', dmax.toFixed(2)],
    );
    info.replaceChildren(
      el('strong', {}, '示意参数'),
      el('span', {}, `反差系数 γ ${gamma.toFixed(2)}`),
      el('span', {}, `密度范围 ${dmin.toFixed(2)} – ${dmax.toFixed(2)}`),
      el(
        'span',
        {},
        `本示意曲线的近直线段跨度约 ${((2 * 1.317) / ((4 * gamma) / (dmax - dmin)) / Math.log10(2)).toFixed(1)} 档`,
      ),
    );
    plot.redraw();
  };
  const g = slider('hd-gamma', '反差系数 γ', gamma, 0.4, 2, 0.01, (v) => {
    gamma = v;
    update();
  });
  const d = slider('hd-dmax', '最大密度', dmax, 1.4, 3.1, 0.01, (v) => {
    dmax = v;
    update();
  });
  controls.append(step('', g.element), step('', d.element));
  update();
  return () => plot.destroy();
}

const figures: FigureDef[] = [
  {
    id: 'transfer',
    conditions:
      '横轴按各自参考白计档 · PQ 逆 EOTF 输入显示光（白 203 cd/m²）· HLG OETF 输入场景光（参考白信号 75%）· Log 场景中灰 0.18',
    reading:
      '实线是标称范围，虚线是公式外推。竖线 ×0.18 表示输入白的 18%。信号图的 PQ 方点为灰卡标称亮度 26 cd/m²，斜率图标出信号随曝光的变化。',
    grade: 'reference',
    highlight:
      '18% 灰卡在 S-Log3 中对应原生码 420，在 BT.2408 标称条件下对应 PQ 10-bit Full 码 389。灰卡的标称显示亮度约为 26 cd/m²。调色或改变曝光会移动实际落点。切换到斜率图，观察每档分配到多少编码信号。',
    provenance: {
      method: '独立数值对照',
      verification:
        '与 Colour Science 0.4.4 比较编码结果。PQ、HLG、DaVinci Intermediate 的绝对容差为 10⁻¹²，LogC4、S-Log3 为 10⁻⁹。',
      data: '各标准的传递函数及厂商公布的编码公式，含 ACEScct 与 DaVinci Intermediate。',
      domain:
        '参考灰列中，PQ 采用 BT.2408-7 表 1 的 26 cd/m²，其余曲线取各自参考白输入的 0.18。PQ 参考白为 203 cd/m²。HLG 的场景参考白编码为 75%，表 1 的 HLG 亮度条件为 1000 cd/m² 参考显示器。Log 原生码与 Legal 重映射分列。Log 图的标称上端为信号 1，浮点调色仍可表示更高码值。',
      approximation: 'HLG 只画 OETF，未含系统 gamma 与 OOTF',
      reference:
        'IEC 61966-2-1；ITU-R BT.709、BT.1886、BT.2100、BT.2408；ARRI LogC4 规范；Sony S-Log3 技术摘要；Blackmagic DaVinci Wide Gamut 白皮书',
      links: [
        {
          label: 'ITU-R BT.2408-7 · 表 1 标称制作亮度',
          href: 'https://www.itu.int/dms_pub/itu-r/opb/rep/R-REP-BT.2408-7-2023-PDF-E.pdf#page=8',
        },
        {
          label: 'Sony · S-Log3 反射率与原生码值',
          href: 'https://pro.sony/s3/cms-static-content/uploadfile/06/1237494271406.pdf#page=6',
        },
      ],
    },
    mount: curveFigure({
      curves: transferCurves,
      x: [-10, 10],
      evReference: 'reference_white',
      linear: (stops) => 2 ** stops,
      xLabel: '相对各自参考白的档数（PQ 显示光，HLG / Log 场景光）',
      yLabel: '编码信号',
      // HLG reaches 2.0063 at +10 stops; leave one 0.2 tick of headroom.
      signalTop: 2.2,
      markers: [
        [0, '漫反射白'],
        [Math.log2(0.18), '输入 ×0.18'],
      ],
      initial: 0,
      summary: {
        title: '码值与余量',
        head: ['白', '参考灰', '白以上 档'],
        row: (c, code) => [
          String(code(c.value(1))),
          String(code(c.value(c.grayCard?.input ?? 0.18))),
          stopsText(c.extrapolateAfter),
        ],
        note: (shown, code) =>
          shown.some((c) => c.id === 'pq')
            ? `PQ 参考灰取 26 cd/m²。若取显示白 ×0.18，则为 36.54 cd/m²、码值 ${code(pqEncode(HDR_REFERENCE_WHITE * 0.18))}。`
            : '',
      },
      extra: (c, stops, range) => {
        if (c.id === 'pq')
          return `${(HDR_REFERENCE_WHITE * 2 ** stops).toPrecision(4)} cd/m²`;
        if (range === 'legal' && ['slog3', 'logc4'].includes(c.id))
          return stops <= c.extrapolateAfter
            ? `Legal 重映射 · 原生码值 ${codeValue(c.value(2 ** stops), BITS, 'full')}`
            : '';
        return null;
      },
    }),
  },
  {
    id: 'tonemap',
    conditions:
      '场景曝光 log₂(L / 0.18) · Rec.709 · D65 · 黑位 0，白位 100 cd/m²',
    reading:
      '横轴为相对 18% 中灰的场景曝光档数。切换 BT.1886 和 sRGB 比较信号与斜率。灰阶条按显示光绘制。',
    grade: 'approximate',
    highlight:
      '曲线显示中性灰的对比分配，饱和灯光的偏色可对照「ACES 2.0 输出变换」。将曝光游标从中灰移向高光，再切换到斜率图。中灰落点影响整体亮度，斜率峰说明对比集中在哪段，肩部压缩窗外和灯具亮部的差异。',
    provenance: {
      method: '性质验证',
      verification:
        '从 −10 到 +8 EV 每 0.25 档检查四种算子的中性灰输出范围，并核对 ACES 2.0 灰阶的单调性。各彩色样本的对照见对应晶格。',
      data: '各算子公开公式；ACES 2.0 按参考 CTL 实现',
      domain:
        '中性输入 R = G = B。默认用 BT.1886 逆 EOTF 编码显示光。选择 sRGB 时，ACES 2.0 采用 Academy 的 sRGB-Piecewise 曲线，其余算子采用 IEC sRGB。',
      approximation:
        'AgX 为 Wrensch 的 6 次多项式近似；Hable 用默认参数（白点 11.2，曝光偏移 ×2）',
      reference:
        'Reinhard et al., SIGGRAPH 2002；Hable, GDC 2010；AMPAS / ASWF, ACES 2.0 Output Transform；Sobotka, AgX',
    },
    mount: curveFigure({
      curves: toneCurves,
      webCurves: toneCurvesSrgb,
      x: [-8, 8],
      evReference: 'scene_gray_0.18',
      linear: (stops) => 0.18 * 2 ** stops,
      xLabel: '相对 18% 中灰的场景曝光（档）',
      yLabel: '显示信号',
      markers: [[0, '中灰 0.18']],
      strips: true,
      initial: 0,
      summary: {
        title: '中灰码值与对比位置',
        head: ['中灰', '斜率峰 档', '0.99 处 档'],
        row: (c, code, peakEv) => {
          const value = (x: number) => c.value(0.18 * 2 ** x);
          return [
            String(code(value(0))),
            stopsText(peakEv),
            stopsText(headroom(value, 0.99)),
          ];
        },
      },
    }),
  },
  {
    id: 'hd',
    conditions: '密度 D 对 log₁₀ H · 逻辑斯谛示意 · 片基灰雾 0.15',
    reading:
      '曲线是胶片密度随曝光量对数的变化；三段底色标出趾部、近直线部和肩部，虚线切线的斜率是 γ，两条水平虚线是片基灰雾和最大密度。',
    grade: 'illustrative',
    highlight:
      '在这条示意曲线上增大 γ，同一密度范围对应的曝光档数就会减少。对照趾部、近直线部和肩部，观察曝光如何影响电影负片的光学密度。纵轴以密度计，不能据此读取屏幕亮度。',
    provenance: {
      method: '教学近似',
      verification:
        'γ 是构造曲线拐点处的斜率。跨度按图中约定的两条分界线计算，未用胶片实测数据拟合，也未模拟冲洗或印片 Look。',
      domain: '密度对 log₁₀ 相对曝光量',
      approximation:
        '逻辑斯谛函数构造，不对应任何具体胶片；趾、肩边界取 k·(x − m) = ±1.317；无分色染料密度曲线',
      reference: 'Hurter & Driffield 1890',
    },
    mount: hdCurve,
  },
];
export const groups: FigureGroup[] = [{ figures }];
