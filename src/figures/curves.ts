import { decodeCamera, encodeCamera } from '../camera-transfers';
import { encodeTransfer } from '../color-management';
import { el, slider, toggle } from '../dom';
import { aces2Srgb } from '../science/aces2';
import { agx, hable, reinhard } from '../science/tonemap';
import {
  davinciDecode,
  davinciEncode,
  hlgEncode,
  HLG_REFERENCE_WHITE,
  pqEncode,
} from '../science/transfer';
import type { FigureContext, FigureDef, FigureGroup } from './page';
import {
  axes,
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
  probe,
  rangeLabel,
  readoutTable,
  segmented,
  SERIES,
  step,
  stepNote,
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
  value: (x: number) => number;
}
function marker(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  x: number,
  text: string,
) {
  ctx.save();
  ctx.strokeStyle = '#ffffff50';
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.moveTo(f.sx(x), f.top);
  ctx.lineTo(f.sx(x), f.top + f.height);
  ctx.stroke();
  ctx.restore();
  // Put the grey and white labels on opposite sides of their nearby markers.
  label(
    ctx,
    text,
    f.sx(x) + (x < 0 ? -4 : 4),
    f.top + 12,
    INK.text,
    x < 0 ? 'right' : 'left',
    11,
  );
}
interface Summary<C extends Curve> {
  title: string;
  head: string[];
  row: (curve: C, code: (signal: number) => number) => string[];
  note?: (curves: C[], code: (signal: number) => number) => string;
}
const BITS = 10;
/** Signal change per stop, central difference. */
const slopeAt = (value: (stops: number) => number, stops: number) =>
  (value(stops + 0.01) - value(stops - 0.01)) / 0.02;

function curveFigure<C extends Curve>(options: {
  curves: C[];
  x: [number, number];
  /** Exposure in stops → linear value fed to each curve. */
  linear: (stops: number) => number;
  xLabel: string;
  yLabel: string;
  signalTop?: number;
  markers: [number, string][];
  strips?: boolean;
  initial: number;
  summary: Summary<C>;
  /** Null omits the extra line. An empty string reserves it outside its valid domain. */
  extra?: (curve: C, stops: number, range: CodeRange) => string | null;
}) {
  return ({ host, controls, readout }: FigureContext) => {
    const visible = new Set(options.curves.map((c) => c.id));
    let exposure = options.initial;
    let range: CodeRange = 'full';
    let view: 'signal' | 'slope' = 'signal';
    let lastFrame: Frame | null = null;
    const table = el('div', { class: 'curve-table' });
    const summary = el('div', { class: 'readout-list' });
    readout.append(table, summary);
    const exposureLabel = el('strong', {});
    const rangeHeading = el('span', { class: 'curve-head' });
    const rows = options.curves.map((curve) => {
      const value = el('code', {});
      const detail = document.createTextNode('');
      const extra = el('span', { class: 'curve-extra', hidden: true });
      const element = el(
        'span',
        {},
        el('i', { style: `background:${curve.color}` }),
        curve.name,
        value,
        el('small', {}, detail, ' ', extra),
      );
      return { curve, value, detail, extra, element };
    });
    const sample = (c: Curve, stops: number) => c.value(options.linear(stops));
    const slope = (c: Curve, stops: number) =>
      slopeAt((x) => sample(c, x), stops);
    const xs = Array.from(
      { length: 400 },
      (_, i) => options.x[0] + ((options.x[1] - options.x[0]) * i) / 399,
    );
    const plot = createCanvas(
      host,
      (ctx, width, height) => {
        const shown = options.curves.filter((c) => visible.has(c.id));
        const stripHeight = options.strips ? 14 : 0;
        const stripBlock = options.strips
          ? shown.length * (stripHeight + 4) + 10
          : 0;
        const y = (c: Curve, x: number) =>
          view === 'signal' ? sample(c, x) : slope(c, x);
        const top =
          view === 'signal'
            ? (options.signalTop ?? 1.05)
            : Math.max(
                0.1,
                ...shown.flatMap((c) => xs.map((x) => slope(c, x))),
              ) * 1.1;
        let left = 56;
        if (options.strips) {
          ctx.save();
          ctx.font = labelFont(11);
          for (const curve of shown) {
            left = Math.max(
              left,
              Math.ceil(ctx.measureText(curve.name).width) + 12,
            );
          }
          ctx.restore();
        }
        const f = frame(width, height - stripBlock, options.x, [0, top], {
          left,
          right: 20,
          top: 24,
          bottom: 46,
        });
        lastFrame = f;
        let yStep = top > 0.5 ? 0.1 : 0.05;
        if (view === 'signal' && top > 1.1) yStep = 0.2;
        if (view === 'slope' && top > 2) yStep = Math.ceil(top / 10);
        // Keep every one-stop gridline even when only alternate labels fit.
        const compactTicks = f.sx(1) - f.sx(0) < 24;
        axes(ctx, f, {
          xTicks: ticks(options.x[0], options.x[1], 1),
          yTicks: ticks(0, top, yStep),
          xLabel: options.xLabel,
          yLabel: view === 'signal' ? options.yLabel : '斜率（信号 / 档）',
          xFormat: (v) => {
            if (compactTicks && v % 2 !== 0) return '';
            return v > 0 ? `+${v}` : String(v);
          },
          yFormat: (v) => v.toFixed(view === 'signal' ? 1 : 2),
        });
        for (const [x, text] of options.markers) marker(ctx, f, x, text);
        for (const c of shown) {
          const end = c.extrapolateAfter;
          const crossesPeak = end !== undefined && end < options.x[1];
          // Include the exact boundary in both strokes, even between samples.
          const solid = crossesPeak ? [...xs.filter((x) => x < end), end] : xs;
          polyline(
            ctx,
            f,
            solid.map((x) => [x, y(c, x)]),
            c.color,
            2,
            c.dash ?? [],
          );
          if (crossesPeak) {
            polyline(
              ctx,
              f,
              [end, ...xs.filter((x) => x > end)].map((x) => [x, y(c, x)]),
              c.color,
              2,
              [5, 4],
            );
          }
          const cursorValue = y(c, exposure);
          if (cursorValue >= 0 && cursorValue <= top) {
            ctx.fillStyle = c.color;
            ctx.beginPath();
            ctx.arc(f.sx(exposure), f.sy(cursorValue), 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        // One annotated square marks the display-referred grey card. A full
        // vertical marker here would imply the same exposure for every curve.
        if (view === 'signal') {
          for (const c of shown) {
            if (!c.grayCard) continue;
            const x = f.sx(Math.log2(c.grayCard.input));
            const y = f.sy(c.value(c.grayCard.input));
            ctx.strokeStyle = INK.bright;
            ctx.lineWidth = 2;
            ctx.strokeRect(x - 4, y - 4, 8, 8);
            label(ctx, c.grayCard.label, x - 7, y - 10, INK.bright, 'right');
          }
        }
        ctx.strokeStyle = INK.bright;
        ctx.beginPath();
        ctx.moveTo(f.sx(exposure), f.top);
        ctx.lineTo(f.sx(exposure), f.top + f.height);
        ctx.stroke();
        if (options.strips) {
          let y = f.top + f.height + 46;
          for (const c of shown) {
            const n = 160;
            for (let i = 0; i < n; i++) {
              const x = options.x[0] + ((options.x[1] - options.x[0]) * i) / n;
              const v = Math.min(Math.max(sample(c, x), 0), 1);
              ctx.fillStyle = css([v, v, v]);
              ctx.fillRect(f.sx(x), y, f.width / n + 1, stripHeight);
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
      },
      `${options.yLabel}；指针或方向键移动曝光游标`,
    );
    const code = (signal: number) => codeValue(signal, BITS, range);
    // Codes, slope peaks and headroom depend on the visible curves and the
    // code range, not on the cursor: recompute them only when those change.
    const updateSummary = () => {
      const shown = rows.filter((row) => visible.has(row.curve.id));
      rangeHeading.textContent = `码值 ${rangeLabel(BITS, range)}`;
      table.replaceChildren(
        exposureLabel,
        rangeHeading,
        ...shown.map((row) => row.element),
      );
      summary.replaceChildren(
        el('strong', {}, options.summary.title),
        readoutTable(
          ['', ...options.summary.head],
          shown.map(({ curve }) => [
            curve.name,
            ...options.summary.row(curve, code),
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
      exposureLabel.textContent = `${formatReadout(exposure, 2, true)} 档 · 线性 ${options.linear(exposure).toPrecision(4)}`;
      for (const row of rows) {
        const c = row.curve;
        if (!visible.has(c.id)) continue;
        const v = sample(c, exposure);
        row.value.textContent = formatReadout(v);
        row.detail.data =
          c.extrapolateAfter !== undefined && exposure > c.extrapolateAfter
            ? `公式外推 · ${formatReadout(slope(c, exposure))} 信号/档`
            : `码值 ${code(v)} · ${formatReadout(slope(c, exposure) * span, 1)} 码值/档`;
        const extra = options.extra?.(c, exposure, range);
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
      step: 0.05,
      value: exposure,
      speed: 2.2,
      bounce: true,
      format: (v) => formatReadout(v, 2, true),
      onChange: (v) => {
        exposure = v;
        update();
      },
    });
    const stopProbe = probe(plot.canvas, (p) => {
      if (!p || !lastFrame) return;
      play.pause();
      play.set(lastFrame.ix(p.x));
    });
    controls.append(
      step(
        '',
        play.element,
        stepNote('或指向画布移动游标', '轻点或横拖图表移动游标'),
      ),
      step(
        '曲线',
        el(
          'div',
          { class: 'curve-toggles' },
          ...options.curves.map((c) => {
            const item = toggle(`curve-${c.id}`, c.name, true, (on) => {
              if (on) visible.add(c.id);
              else visible.delete(c.id);
              updateSummary();
              update();
            });
            item.lastElementChild?.prepend(
              el('i', { class: 'curve-chip', style: `background:${c.color}` }),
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
            plot.redraw();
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
      stopProbe();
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
/** Stop of the steepest point in a range (maximum local contrast). */
function steepest(value: (stops: number) => number, from: number, to: number) {
  let best = from,
    slope = -Infinity;
  for (let x = from; x <= to; x += 0.01) {
    const s = slopeAt(value, x);
    if (s > slope) {
      slope = s;
      best = x;
    }
  }
  return { stops: best, slope };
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
] satisfies (Curve & { extrapolateAfter: number })[];
const encode = (v: number) =>
  encodeTransfer(Math.min(Math.max(v, 0), 1), 'srgb');
export const toneCurves: Curve[] = [
  {
    id: 'clip',
    name: '直接裁剪',
    color: '#8d8d8d',
    dash: [4, 4],
    value: (x) => encode(x),
  },
  {
    id: 'reinhard',
    name: 'Reinhard',
    color: SERIES[3],
    value: (x) => encode(reinhard(x)),
  },
  {
    id: 'hable',
    name: 'Hable',
    color: SERIES[0],
    value: (x) => encode(hable(x)),
  },
  {
    id: 'aces',
    name: 'ACES 2.0',
    color: SERIES[4],
    value: (x) => aces2Srgb([x, x, x])[0],
  },
  {
    id: 'agx',
    name: 'Minimal AgX',
    color: SERIES[1],
    value: (x) => encode(agx([x, x, x])[0]),
  },
];

function hdCurve({ host, controls, readout }: FigureContext) {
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
      '实线是标称信号，虚线是公式外推。竖线 ×0.18 表示各曲线输入白的 18%；PQ 曲线上的方点标出 18% 反射灰卡的标称显示亮度 26 cd/m²。切换 Full / Legal 可读出两种量化范围的码值。',
    grade: 'reference',
    highlight:
      '18% 灰卡在 S-Log3 中对应原生码 420，在 BT.2408 标称条件下对应 PQ 10-bit Full 码 389。灰卡的标称显示亮度约为 26 cd/m²。调色或改变曝光会移动实际落点。切换到斜率图，观察每档分配到多少编码信号。',
    provenance: {
      method: '独立数值对照',
      verification:
        '与 Colour Science 0.4.4 比较编码结果。PQ、HLG、DaVinci Intermediate 的绝对容差为 10⁻¹²，LogC4、S-Log3 为 10⁻⁹。',
      data: '各标准的传递函数及厂商公布的编码公式。',
      domain:
        '参考灰列中，PQ 采用 BT.2408-7 表 1 的 26 cd/m²，其余曲线取各自参考白输入的 0.18。PQ 参考白为 203 cd/m²。HLG 的场景参考白编码为 75%，表 1 的 HLG 亮度条件为 1000 cd/m² 参考显示器。Log 原生码与 Legal 重映射分列。',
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
      '横轴 log₂(L / 0.18) · Reinhard、Hable、ACES 2.0、Minimal AgX · 输出 sRGB 编码',
    reading:
      '每条曲线是一种色调映射：横轴为相对 18% 中灰的场景曝光档数，纵轴为 sRGB 编码的显示值。图下方的灰阶条是各曲线在同一曝光范围内的实际输出。',
    grade: 'approximate',
    highlight:
      '曲线显示中性灰的对比分配，饱和灯光的偏色可对照「ACES 2.0 输出变换」。将曝光游标从中灰移向高光，再切换到斜率图。中灰落点影响整体亮度，斜率峰说明对比集中在哪段，肩部压缩窗外和灯具亮部的差异。',
    provenance: {
      method: '性质验证',
      verification:
        '从 −10 到 +8 EV 每 0.25 档检查四种算子的中性灰输出范围，并核对 ACES 2.0 灰阶的单调性。各彩色样本的对照见对应晶格。',
      data: '各算子公开公式；ACES 2.0 按参考 CTL 实现',
      domain:
        '单通道中性输入（R = G = B）。ACES 2.0 使用 Rec.709 D65、100 cd/m² 的 sRGB-Piecewise 监视器曲线。其他算子对线性显示值做标准 sRGB 编码。',
      approximation:
        'AgX 为 Wrensch 的 6 次多项式近似；Hable 用默认参数（白点 11.2，曝光偏移 ×2）',
      reference:
        'Reinhard et al., SIGGRAPH 2002；Hable, GDC 2010；AMPAS / ASWF, ACES 2.0 Output Transform；Sobotka, AgX',
    },
    mount: curveFigure({
      curves: toneCurves,
      x: [-8, 8],
      linear: (stops) => 0.18 * 2 ** stops,
      xLabel: '相对 18% 中灰的场景曝光（档）',
      yLabel: '显示值（sRGB 编码）',
      markers: [[0, '中灰 0.18']],
      strips: true,
      initial: 0,
      summary: {
        title: '中灰码值与对比位置',
        head: ['中灰', '斜率峰 档', '0.99 处 档'],
        row: (c, code) => {
          const value = (x: number) => c.value(0.18 * 2 ** x);
          return [
            String(code(value(0))),
            stopsText(steepest(value, -8, 8).stops),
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
