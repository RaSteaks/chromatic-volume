import Color from 'colorjs.io';
import { encodeTransfer } from '../color-management';
import agxReference from '../data/agx-reference.json' with { type: 'json' };
import { el } from '../dom';
import { platePainters } from '../plate-source';
import { defaultState, type Vec3 } from '../model';
import { gamutCompress } from '../science/gamut-compress';
import { aces2, aces2Primaries, aces2SrgbCode } from '../science/aces2';
import { D65_XY, multiply, primariesMatrix } from '../science/linear';
import { agx } from '../science/tonemap';
import '../camera-gamuts';
import { VolumeView, type VolumeData } from '../volume';
import type { FigureContext, FigureDef, FigureGroup } from './page';
import {
  css,
  formatReadout,
  readoutTable,
  segmented,
  step,
  stepNote,
} from './plot';
import { createLattice, type LatticeKeyframe } from './lattice';

const N = 9;
const nodes: Vec3[] = [];
for (let b = 0; b < N; b++)
  for (let g = 0; g < N; g++)
    for (let r = 0; r < N; r++)
      nodes.push([r, g, b].map((v) => v / (N - 1)) as Vec3);
const index = (r: number, g: number, b: number) => r + g * N + b * N * N;
// Lattice edges as polylines along each axis.
const polylines: number[][] = [];
for (let a = 0; a < N; a++)
  for (let c = 0; c < N; c++) {
    polylines.push([...Array(N).keys()].map((i) => index(i, a, c)));
    polylines.push([...Array(N).keys()].map((i) => index(a, i, c)));
    polylines.push([...Array(N).keys()].map((i) => index(a, c, i)));
  }

const clip = (v: number) => Math.min(Math.max(v, 0), 1);
const encode = (rgb: Vec3) => rgb.map((v) => encodeTransfer(v, 'srgb')) as Vec3;
const encodings = [
  { id: 'bt1886', name: 'BT.1886' },
  { id: 'srgb', name: 'sRGB-Piecewise' },
] as const;
type AcesEncoding = (typeof encodings)[number]['id'];
const encodingLabel = (mode: AcesEncoding) =>
  mode === 'bt1886' ? encodings[0].name : encodings[1].name;

interface Swatch {
  label: string;
  u: Vec3;
  blenderSrgb?: Vec3;
}
interface LatticeSpec {
  keyframes: LatticeKeyframe[];
  acesEncoding?: AcesEncoding;
  zoom?: number;
  /** Preset colours that can be followed through the transform. */
  swatches: Swatch[];
  readout?: (t: number, positions: Vec3[]) => string;
  /** Re-encode current positions when both endpoints share a physical RGB space. */
  display?: (position: Vec3, t: number) => Vec3 | undefined;
}
const fixed = (position: Vec3) => position.map((v) => formatReadout(v, 3));
const reducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function latticeFigure(initial: LatticeSpec) {
  return ({
    host,
    controls,
    readout,
    measure,
    provideCsv,
    describePlate,
  }: FigureContext) => {
    let spec = initial;
    const camera = Object.assign(defaultState(), {
      zoom: spec.zoom ?? 0.95,
      yaw: Math.PI / 4,
      pitch: 0.5,
      flatColors: true,
    });
    const canvas = el('canvas', {
      tabindex: 0,
      role: 'img',
      'aria-label': '变换晶格；点击节点跟踪，拖动旋转，方向键旋转，加减号缩放',
    });
    host.append(canvas);
    const last = spec.keyframes.length - 1;
    let interpolate = createLattice(spec.keyframes, nodes);
    // Open on the completed transform; intermediate frames are only a transition.
    let t = last;
    let destination = last;
    let tracked: Swatch = spec.swatches[0];
    let follow = createLattice(spec.keyframes, [tracked.u]);
    let data: VolumeData;
    const view = new VolumeView(canvas, camera, paint, (node) => {
      const [r, g, b] = nodes[node].map((v) => Math.round(v * (N - 1)));
      track({ label: `节点 ${r}·${g}·${b}`, u: nodes[node] });
    });
    platePainters.set(canvas, (ctx) => {
      const surface = new VolumeView(ctx.canvas, { ...camera });
      surface.draw(data, null);
    });
    const caption = (
      progress: number,
      lattice: ReturnType<typeof interpolate>,
    ) => {
      const values = spec.readout?.(progress, lattice.positions);
      return values ? `${lattice.label} · ${values}` : lattice.label;
    };
    const liveCaption = el('span', {});
    // Endpoints and the transition between each adjacent pair have different
    // captions. Let their actual wrapped text size the slot at every viewport.
    const phases = spec.keyframes.flatMap((_, i) => (i ? [i - 0.5, i] : [0]));
    const status = el('p', { class: 'figure-stage-label lattice-status' });
    function sizeCaption() {
      status.replaceChildren(
        liveCaption,
        ...phases.map((phase) =>
          el('span', {
            'aria-hidden': 'true',
            'data-caption': caption(phase, interpolate(phase)),
          }),
        ),
      );
    }
    sizeCaption();
    const trackInfo = el('div', { class: 'readout-list' });
    const centre = (p: Vec3) => p.map((v) => v - 0.5) as Vec3;
    // Camera changes only reproject the current lattice. Rebuild node and
    // edge colours when the transition or tracked swatch actually changes.
    function paint() {
      view.draw(data, null);
      canvas.dataset.painted = String(Number(canvas.dataset.painted ?? 0) + 1);
    }
    function draw() {
      const current = interpolate(t);
      const positions = current.positions.map(centre);
      const display = Number.isInteger(t) ? undefined : spec.display;
      const colors = display
        ? current.positions.map((p, i) => display(p, t) ?? current.colors[i])
        : current.colors;
      // The tracked colour: its position in every state, and where it is now.
      const path = spec.keyframes.map((_, index) => follow(index));
      const here = follow(t);
      const hereColor = display?.(here.positions[0], t) ?? here.colors[0];
      data = {
        positions,
        colors,
        axes: current.axes,
        cube: true,
        radius: 2.3,
        linesBehind: true,
        lines: [
          ...polylines.map((line) => ({
            points: line.map((i) => positions[i]),
            color: '#ffffff20',
            width: 0.8,
            segmentColors: line.slice(1).map((i, k) => {
              const a = colors[line[k]],
                b = colors[i];
              return css(a.map((v, axis) => (v + b[axis]) / 2) as Vec3, 0.55);
            }),
          })),
          {
            points: path.map((frame) => centre(frame.positions[0])),
            color: '#ffffffd0',
            width: 1.4,
            front: true,
            dots: path.map((frame) => frame.colors[0]),
            dotRadius: 3.6,
          },
          {
            points: [here.positions[0], here.positions[0]].map(centre),
            color: '#ffffff',
            width: 1.6,
            front: true,
            dots: [hereColor, hereColor],
            dotRadius: 6.5,
          },
        ],
      };
      paint();
      const text = caption(t, current);
      // Interpolated positions are for teaching, not model coordinates.
      const stage = spec.keyframes[t];
      if (stage) {
        const values = (stage.format ?? fixed)(stage.position(tracked.u));
        const output = t === last && spec.acesEncoding;
        const label = output ? encodingLabel(output) : stage.short;
        const channels = output ? stage.axes : ['R', 'G', 'B'];
        measure(
          ['跟踪', tracked.label, css(hereColor)],
          [label + ' · ' + channels[0], values[0]],
          [label + ' · ' + channels[1], values[1]],
          [label + ' · ' + channels[2], values[2]],
        );
      } else
        measure(['跟踪', tracked.label, css(hereColor)], ['状态', '过渡示意']);
      if (liveCaption.textContent !== text) liveCaption.textContent = text;
      canvas.setAttribute(
        'aria-description',
        `${current.label}；坐标轴：${current.axes.join('、')}`,
      );
      canvas.dataset.progress = t.toFixed(3);
      canvas.dataset.tracked = tracked.label;
    }

    // States: a click moves to a keyframe; the motion in between is only a transition.
    let frame = 0;
    function goTo(target: number) {
      destination = target;
      cancelAnimationFrame(frame);
      const from = t;
      if (reducedMotion() || from === target) {
        t = target;
        draw();
        return;
      }
      const duration = 420 * Math.max(1, Math.abs(target - from));
      let start = 0;
      const tick = (time: number) => {
        start ||= time;
        const k = Math.min((time - start) / duration, 1);
        t = k === 1 ? target : from + (target - from) * k;
        draw();
        if (k < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }
    const states = segmented(
      '状态',
      spec.keyframes.map((keyframe, i) => ({
        id: String(i),
        name: keyframe.short,
      })),
      String(last),
      (id) => goTo(Number(id)),
    );

    const picks = spec.swatches.map((swatch) => {
      const item = el(
        'button',
        { type: 'button', class: 'swatch-pick', 'aria-pressed': 'false' },
        el('i', {
          style: `background:${css(spec.keyframes[0].color(swatch.u))}`,
        }),
        el('i', {
          style: `background:${css(spec.keyframes[last].color(swatch.u))}`,
        }),
        swatch.label,
      );
      item.addEventListener('click', () => track(swatch));
      return item;
    });
    function track(next: Swatch) {
      tracked = next;
      follow = createLattice(spec.keyframes, [next.u]);
      // A clicked lattice node and its preset represent the same input.
      const reference =
        next.blenderSrgb ??
        spec.swatches.find(
          (s) => s.blenderSrgb && s.u.every((v, i) => v === next.u[i]),
        )?.blenderSrgb;
      picks.forEach((item, i) =>
        item.setAttribute('aria-pressed', String(spec.swatches[i] === next)),
      );
      trackInfo.replaceChildren(
        el('strong', {}, `跟踪：${next.label}`),
        readoutTable(
          [
            '',
            ...spec.keyframes.map((keyframe) => keyframe.short),
            ...(reference ? [`Blender ${agxReference.blender}`] : []),
          ],
          [
            ...[0, 1, 2].map((axis) => [
              'RGB'[axis],
              ...spec.keyframes.map((keyframe) => {
                const p = keyframe.position(next.u);
                if (!keyframe.format && reference)
                  return formatReadout(p[axis], 5);
                return (keyframe.format ?? fixed)(p)[axis];
              }),
              ...(reference ? [formatReadout(reference[axis], 5)] : []),
            ]),
            [
              '色样',
              ...spec.keyframes.map((keyframe) =>
                el('i', {
                  class: 'track-chip',
                  style: `background:${css(keyframe.color(next.u))}`,
                }),
              ),
              ...(reference
                ? [
                    el('i', {
                      class: 'track-chip',
                      style: `background:${css(reference)}`,
                    }),
                  ]
                : []),
            ],
          ],
        ),
      );
      if (spec.acesEncoding) {
        const y = acesPoint(next.u).nits;
        trackInfo.append(
          el(
            'span',
            {},
            `显示 Y ${formatReadout(y, 4)} cd/m² · ${encodingLabel(spec.acesEncoding)} 全范围`,
          ),
        );
      }
      draw();
    }

    if (initial.acesEncoding) {
      let encoding = initial.acesEncoding;
      const output = segmented('显示编码', encodings, encoding, (id) => {
        if (id === encoding) return;
        encoding = id;
        spec =
          id === 'bt1886' ? transformLattices.aces : transformLattices.acesSrgb;
        // Keep camera orientation, selected node and current animation phase.
        // The colour chips use the same physical display light in either mode.
        interpolate = createLattice(spec.keyframes, nodes);
        sizeCaption();
        track(tracked);
      });
      controls.append(step('显示编码', output));
      provideCsv(
        '导出 9³ 场景格点与跟踪色的曝光、线性显示光、亮度和所选编码信号',
        () => acesLatticeRows(encoding, tracked, t === 0 ? 'input' : 'output'),
        () => {
          // Intermediate animation coordinates are not measured colour data.
          if (t === destination) return;
          cancelAnimationFrame(frame);
          t = destination;
          draw();
        },
      );
      describePlate(() => ({
        notes: `当前${spec.keyframes[t].short} · ${encodingLabel(encoding)} 全范围 · ${tracked.label} 显示 Y ${formatReadout(acesPoint(tracked.u).nits, 4)} cd/m²。`,
      }));
    }

    controls.append(
      step('状态', states),
      step(
        '跟踪',
        el(
          'div',
          {
            class: 'swatch-table',
            role: 'group',
            'aria-label': '跟踪色样；左半为输入色，右半为最终输出色',
          },
          ...picks,
        ),
        stepNote('或点击画布上任一节点'),
      ),
      step(
        '视角',
        stepNote(
          '拖动旋转 · 方向键 · 加减号缩放',
          '横向拖动旋转，上下滑动翻页',
        ),
      ),
    );
    readout.append(status, trackInfo);
    track(tracked);
    return () => {
      cancelAnimationFrame(frame);
      view.destroy();
    };
  };
}

// Tone mapping: the input lattice spans ±6.5 stops around 18 % grey per channel.
const EV = 6.5;
const evDigits = new Intl.NumberFormat('en', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 3,
});
const exposure = (u: number) => -EV + 2 * EV * u;
const sceneLinear = (u: Vec3) => u.map((v) => 0.18 * 2 ** exposure(v)) as Vec3;
const toneSwatches = [
  { label: '中灰 0.18', u: [0.5, 0.5, 0.5] as Vec3 },
  { label: '+3 EV 灰', u: [0.5 + 3 / 13, 0.5 + 3 / 13, 0.5 + 3 / 13] as Vec3 },
  { label: '高亮红', u: [0.9, 0.5, 0.5] as Vec3 },
  { label: '高亮蓝', u: [0.5, 0.5, 0.95] as Vec3 },
  { label: '极亮青', u: [0.6, 1, 1] as Vec3 },
];
function toneFigure(
  name: string,
  output: (u: Vec3) => Vec3,
  swatches: Swatch[],
  preview = output,
): LatticeSpec {
  return {
    keyframes: [
      {
        name: '输入：每通道 log₂ 曝光（−6.5 至 +6.5 EV）',
        short: '输入',
        format: (u) =>
          u.map((v) => {
            const ev = exposure(v);
            return `${ev >= 0 ? '+' : '−'}${evDigits.format(Math.abs(ev))} EV`;
          }),
        axes: ['R EV', 'G EV', 'B EV'],
        position: (u) => u,
        color: (u) => encode(sceneLinear(u).map(clip) as Vec3),
      },
      {
        name: `输出：${name} · R′G′B′`,
        short: '输出',
        axes: ['R′', 'G′', 'B′'],
        position: output,
        color: preview,
      },
    ],
    swatches,
  };
}

const rec709ToXyz = primariesMatrix(aces2Primaries['BT.709'], D65_XY);
// The ACES rendering is identical for both encodings. Keep the display light,
// native signal and browser colour separate at every node, including exports.
function sampleAces(u: Vec3) {
  const scene = sceneLinear(u);
  const linear = aces2(scene);
  return {
    scene,
    linear,
    nits: 100 * multiply(rec709ToXyz, linear)[1],
    bt1886: linear.map((v) => encodeTransfer(v, 'bt1886', 0, 100)) as Vec3,
    srgb: linear.map(aces2SrgbCode) as Vec3,
    preview: encode(linear),
  };
}
// Positions are immutable. Each appears in the lattice, tracking table and
// both encoding views, so the expensive JMh transform need only run once.
const acesSamples = new WeakMap<Vec3, ReturnType<typeof sampleAces>>();
function acesPoint(u: Vec3) {
  const cached = acesSamples.get(u);
  if (cached) return cached;
  const sample = sampleAces(u);
  acesSamples.set(u, sample);
  return sample;
}

function acesFigure(encoding: AcesEncoding): LatticeSpec {
  const spec = toneFigure(
    `ACES 2.0 · ${encodingLabel(encoding)}`,
    (u) => acesPoint(u)[encoding],
    toneSwatches,
    (u) => acesPoint(u).preview,
  );
  spec.keyframes[1].format = (values) => values.map((v) => formatReadout(v, 5));
  return { ...spec, acesEncoding: encoding };
}

/** Emit each of the 729 grid points once, plus the tracked sample if off-grid. */
export function acesLatticeRows(
  encoding: AcesEncoding,
  tracked: Swatch,
  stage: 'input' | 'output',
) {
  const selected = nodes.findIndex((u) =>
    u.every((value, i) => value === tracked.u[i]),
  );
  const samples = selected < 0 ? [...nodes, tracked.u] : nodes;
  const trackedIndex = selected < 0 ? nodes.length : selected;
  return samples.map((u, i) => {
    const point = acesPoint(u);
    const signal = point[encoding];
    const isTracked = i === trackedIndex;
    return {
      node_index: i < nodes.length ? i : null,
      stage,
      selected: isTracked,
      tracked_label: isTracked ? tracked.label : '',
      input_space: 'Linear Rec.709 D65',
      ev_r: exposure(u[0]),
      ev_g: exposure(u[1]),
      ev_b: exposure(u[2]),
      scene_r: point.scene[0],
      scene_g: point.scene[1],
      scene_b: point.scene[2],
      output_transform: 'ACES 2.0',
      output_space: 'BT.709 D65',
      black_cd_m2: 0,
      white_cd_m2: 100,
      display_linear_r: point.linear[0],
      display_linear_g: point.linear[1],
      display_linear_b: point.linear[2],
      display_y_cd_m2: point.nits,
      encoding: encodingLabel(encoding),
      signal_range: 'full',
      signal_r: signal[0],
      signal_g: signal[1],
      signal_b: signal[2],
    };
  });
}

const primaries = [
  { label: '红', u: [1, 0, 0] as Vec3 },
  { label: '黄', u: [1, 1, 0] as Vec3 },
  { label: '绿', u: [0, 1, 0] as Vec3 },
  { label: '青', u: [0, 1, 1] as Vec3 },
  { label: '蓝', u: [0, 0, 1] as Vec3 },
  { label: '品红', u: [1, 0, 1] as Vec3 },
];

// ACES RGC: S-Gamut3 linear lattice → AP1 coordinates → compressed.
const toAp1 = (u: Vec3) =>
  Color.Space.get('camera-sgamut3').to('acescg', u) as Vec3;
// Extended sRGB: the display layer clips, so Display P3 keeps what lies beyond sRGB.
const ap1Display = (ap1: Vec3) =>
  Color.Space.get('acescg').to('srgb', ap1) as Vec3;
const outside = (rgb: Vec3) => rgb.some((v) => v < -1e-9);
const rgcSpec: LatticeSpec = {
  zoom: 0.78,
  swatches: primaries,
  display: (position, t) => (t >= 1 ? ap1Display(position) : undefined),
  keyframes: [
    {
      name: 'S-Gamut3 线性立方体（自身坐标）',
      short: 'S-Gamut3',
      axes: ['R S-Gamut3', 'G S-Gamut3', 'B S-Gamut3'],
      position: (u) => u,
      color: (u) => ap1Display(toAp1(u)),
    },
    {
      name: '同一批颜色放进 ACES AP1 坐标：部分通道变成负值',
      short: 'AP1',
      axes: ['R AP1', 'G AP1', 'B AP1'],
      position: toAp1,
      color: (u) => ap1Display(toAp1(u)),
    },
    {
      name: 'ACES 参考色域压缩（RGC）后',
      short: 'RGC 后',
      axes: ['R AP1', 'G AP1', 'B AP1'],
      position: (u) => gamutCompress(toAp1(u)),
      color: (u) => ap1Display(gamutCompress(toAp1(u))),
    },
  ],
  // Before t = 1 the morph mixes different coordinate systems; AP1 tests
  // are meaningful only once every plotted position is expressed in AP1.
  readout: (t, positions) =>
    t < 1
      ? ''
      : `当前 AP1 晶格：${positions.filter(outside).length} / ${positions.length} 个节点在 AP1 之外（含负通道）`,
};

export const transformLattices = {
  aces: acesFigure('bt1886'),
  acesSrgb: acesFigure('srgb'),
  agx: toneFigure('Minimal AgX · sRGB', (u) => encode(agx(sceneLinear(u))), [
    { ...toneSwatches[0], blenderSrgb: agxReference.grey as Vec3 },
    ...toneSwatches.slice(1),
    {
      label: '蓝色对照',
      u: agxReference.blueNode.map((i) => i / (N - 1)) as Vec3,
      blenderSrgb: agxReference.blue as Vec3,
    },
  ]),
  rgc: rgcSpec,
};

const figures: FigureDef[] = [
  {
    id: 'aces',
    conditions:
      '线性 Rec.709 · 18% 灰 ±6.5 EV · ACES 2.0 JMh · BT.709 D65 · 0–100 cd/m² · 默认 BT.1886',
    reading:
      '9³ 个场景样本沿每个通道按曝光档均匀取样。输出坐标为所选显示编码的全范围 R′G′B′，虚线框对应 0–1。切换编码会移动节点，显示亮度 Y 和预览色保持一致。白线连接跟踪色的输入和输出。',
    grade: 'reference',
    highlight:
      '跟踪「高亮蓝」可见颜色向白收拢，按 Oklab 衡量仍略偏紫。分析霓虹或车灯时，可比较输入与输出的通道比例。ACES 2.0 的色调曲线只改 J，色度压缩随亮度收拢 M，色域压缩沿等 h 线进行。JMh 色相基本不变，残余偏差来自最终的 0–1 裁剪。两种模型的等色相线不同。中性灰到场景值 128（中灰以上约 9.5 档）才达 100 cd/m²，本晶格内没有节点到达显示白。',
    provenance: {
      method: '独立数值对照',
      verification:
        '与 OpenColorIO 2.6.0 的 CPU 输出比较，9³ 个格点的 BT.1886 最大通道绝对误差约 7.82 × 10⁻⁶。sRGB-Piecewise 另测 2,867 个样本，最大误差约 1.94 × 10⁻⁵。',
      data: 'ACES 2.0 参考 CTL。色域尖点的 J、M 和上包络逆指数来自 OpenColorIO 2.6.0 的 Rec.709 D65、100 cd/m² 预设。',
      domain:
        '线性 Rec.709 场景值经 Bradford 适配转为 ACES2065-1。JMh 渲染后，BT.709 D65 线性显示光以 100 cd/m² 归一化。默认采用零黑位 BT.1886 反 EOTF，另提供 ACES sRGB-Piecewise 对照。画布按同一显示光生成预览。',
      approximation:
        '360 组色域边界参数按实际色相间距插值。过渡动画仅表示坐标变化，导出保留两个端点。',
      reference:
        'AMPAS / ASWF, ACES 2.0 Output Transform；Hellwig 2022 CAM（ACES 简化版）',
      links: [
        {
          label: 'ITU-R BT.1886 · 参考显示器 EOTF',
          href: 'https://www.itu.int/rec/R-REC-BT.1886/en',
        },
        {
          label: 'OpenColorIO 2.6 · 色域压缩实现',
          href: 'https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/v2.6.0/src/OpenColorIO/ops/fixedfunction/ACES2/Transform.cpp#L1082',
        },
        {
          label: 'ACES · 显示编码与暗部连接点',
          href: 'https://github.com/aces-aswf/aces-core/blob/main/lib/Lib.Academy.DisplayEncoding.ctl#L53-L70',
        },
      ],
    },
    mount: latticeFigure(transformLattices.aces),
  },
  {
    id: 'agx',
    conditions:
      'inset → log₂ [−12.47, +4.03] EV → 6 次多项式 → outset · sRGB 编码',
    reading:
      '每个点是一个场景颜色，9×9×9 个，在每通道 ±6.5 EV 内均匀取样。输出状态把每个点画在它经 Minimal AgX 后的显示 R′G′B′ 坐标上，点色即输出颜色；虚线框是坐标 0–1 的范围。白色连线标出被跟踪颜色从输入到输出的位移。',
    grade: 'approximate',
    highlight:
      '选择「蓝色对照」，比较同一蓝色样本的红通道，Minimal AgX 为 0.22238，Blender AgX 为 0.01124。再切回中灰，观察近似误差随颜色的变化。两列使用相同的线性 Rec.709 输入和 sRGB 输出。',
    provenance: {
      method: '模型对照',
      verification:
        '对比 Blender 4.3.0 的官方 AgX 视图，9³ 晶格的最大 sRGB 通道差为 0.21114。表中提供中灰和蓝色两个对照样本。',
      data: 'Benjamin Wrensch，Minimal AgX implementation, 2023',
      domain:
        '线性 Rec.709 输入。多项式输出按 gamma 2.2 解码为线性显示值，再做标准 sRGB 编码。',
      approximation:
        '默认对比度六次多项式。Blender 对照取 4.3.0 官方 OCIO 配置、sRGB 显示、AgX 视图、曝光 0、无附加 Look。',
      reference:
        'Wrensch, Minimal AgX；Blender 4.3.0 colormanagement/config.ocio',
      links: [
        {
          label: 'Blender 4.3.0 · 官方 AgX 配置与 LUT',
          href: 'https://github.com/blender/blender/tree/v4.3.0/release/datafiles/colormanagement',
        },
      ],
    },
    mount: latticeFigure(transformLattices.agx),
  },
  {
    id: 'rgc',
    conditions:
      'S-Gamut3 → AP1 · 阈值 0.815 / 0.803 / 0.880 · 极限 1.147 / 1.264 / 1.312 · 幂 1.2',
    reading:
      '每个点是一个 S-Gamut3 线性颜色，9×9×9 个均匀取样。三个状态依次把同一批点画在 S-Gamut3 自身坐标、AP1 坐标、RGC 压缩后的 AP1 坐标上；虚线框是坐标 0–1 的范围，框外靠近原点一侧即负通道。白色连线标出被跟踪颜色经过的三个位置。',
    grade: 'reference',
    highlight:
      '高饱和灯光进入 ACES 工作空间时，可能产生负 AP1 通道。切换 AP1 和 RGC 后两个状态，比较含负通道的节点数。S-Gamut3 转入 AP1 后按 d = (A − c) / |A| 压缩，A = max(R,G,B)，A = 0 时输出零。RGC 用于工作色域压缩，最终显示映射另行处理。AP1 通道大于 1 仍可能处于色域内。',
    provenance: {
      method: '性质验证',
      verification:
        '检查阈值内保持原值、极限映射到边界，以及最大通道为零或接近零时的输出。此 9³ 晶格中含负通道的节点由 206 个减至 0 个。',
      data: 'ACES 1.3 RGC 参数',
      domain: 'S-Gamut3 线性值经矩阵进入 AP1（ACEScg）坐标后压缩',
      reference: 'AMPAS, ACES Reference Gamut Compression, ACES 1.3, 2021',
      links: [
        {
          label: 'ACES · Reference Gamut Compression 规范',
          href: 'https://docs.acescentral.com/rgc/specification/',
        },
      ],
    },
    mount: latticeFigure(transformLattices.rgc),
  },
];
export const groups: FigureGroup[] = [{ figures }];
