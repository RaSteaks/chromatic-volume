import { displayName } from '../display';
import Color from 'colorjs.io';
import tm30 from '../data/tm30.json' with { type: 'json' };
import { el, slider, toggle } from '../dom';
import type { Vec3 } from '../model';
import {
  bradford,
  D65,
  invert,
  multiply,
  type Mat3,
  xyToXYZ,
  xyzToXy,
} from '../science/linear';
import {
  A_SPD,
  blackbodySpd,
  CAMERAS,
  cctDuv,
  CMF,
  CMF_10,
  D65_SPD,
  emissionToXYZ,
  metamericPair,
  reflectanceToXYZ,
  RGB_CMF,
  spectralLocus,
  WAVELENGTHS,
  xyToUvPrime,
} from '../science/spectral';
import '../targets';
import type { FigureContext, FigureDef, FigureGroup } from './page';
import {
  axes,
  chromaticityColor,
  createCanvas,
  css,
  displayRgb,
  frame,
  INK,
  label,
  playback,
  polyline,
  probe,
  readoutTable,
  segmented,
  select,
  SERIES,
  step,
  stepNote,
  ticks,
  type Frame,
} from './plot';

const LAMBDA: [number, number] = [380, 780];
const series = (values: number[], start = 380, step = 5) =>
  values.map((v, i) => [start + i * step, v] as [number, number]);
const at = (values: number[], lambda: number) => {
  const p = (lambda - 380) / 5;
  const i = Math.min(Math.floor(p), values.length - 2);
  return values[i] + (values[i + 1] - values[i]) * (p - i);
};
const spectralColors = WAVELENGTHS.map((_, i) =>
  css(chromaticityColor([CMF.x[i], CMF.y[i], CMF.z[i]])),
);
function spectrumBand(ctx: CanvasRenderingContext2D, f: Frame) {
  const y = f.top + f.height + 22,
    h = 5;
  WAVELENGTHS.forEach((w, i) => {
    const brightness = Math.min(CMF.y[i] * 3, 1);
    ctx.globalAlpha = 0.25 + 0.75 * brightness;
    ctx.fillStyle = spectralColors[i];
    ctx.fillRect(f.sx(w - 2.5), y, f.sx(w + 2.5) - f.sx(w - 2.5) + 0.5, h);
  });
  ctx.globalAlpha = 1;
}
const spectralPad = { left: 56, right: 20, top: 24, bottom: 54 };
function cursor(ctx: CanvasRenderingContext2D, f: Frame, lambda: number) {
  ctx.save();
  ctx.strokeStyle = INK.bright;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(f.sx(lambda), f.top);
  ctx.lineTo(f.sx(lambda), f.top + f.height);
  ctx.stroke();
  ctx.restore();
}
function dot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  radius = 4.5,
) {
  ctx.fillStyle = color;
  ctx.strokeStyle = INK.canvas;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fill();
}
function swatch(label: string, rgb: Vec3, note = '') {
  return el(
    'div',
    { class: 'readout-swatch' },
    el('i', { style: `background:${css(rgb)}` }),
    el('span', {}, label, note ? el('small', {}, note) : null),
  );
}

// ------------------------------------------------------------ CMF figures
function cmfFigure(kind: 'xyz' | 'rgb') {
  return ({ host, controls, readout }: FigureContext) => {
    const curves =
      kind === 'xyz'
        ? [
            { name: 'x̄', values: CMF.x, color: SERIES[0] },
            { name: 'ȳ', values: CMF.y, color: SERIES[1] },
            { name: 'z̄', values: CMF.z, color: SERIES[2] },
          ]
        : [
            { name: 'r̄', values: RGB_CMF.r, color: SERIES[0] },
            { name: 'ḡ', values: RGB_CMF.g, color: SERIES[1] },
            { name: 'b̄', values: RGB_CMF.b, color: SERIES[2] },
          ];
    const ten = [CMF_10.x, CMF_10.y, CMF_10.z];
    // Reserve space for both observers so toggling the overlay keeps the
    // same scale and the taller 10° z̄ peak remains fully visible.
    const all = [
      ...curves.flatMap((c) => c.values),
      ...(kind === 'xyz' ? ten.flat() : []),
    ];
    const range: [number, number] = [
      Math.min(0, ...all) * 1.1,
      Math.max(...all) * 1.08,
    ];
    let lambda = 520;
    let showTen = false;
    let lastFrame: Frame | null = null;
    const info = el('div', { class: 'readout-list' });
    readout.append(info);
    const plot = createCanvas(
      host,
      (ctx, width, height) => {
        const f = frame(width, height, LAMBDA, range, spectralPad);
        lastFrame = f;
        if (range[0] < 0) {
          ctx.fillStyle = '#e0797a14';
          ctx.fillRect(f.left, f.sy(0), f.width, f.top + f.height - f.sy(0));
          label(
            ctx,
            '负值区域：需要把这个原色加到待匹配的光上',
            f.left + 8,
            f.sy(0) + 12,
            '#e0797a',
            'left',
            11,
          );
        }
        axes(ctx, f, {
          xTicks: ticks(400, 780, 50),
          yTicks: ticks(range[0], range[1], kind === 'xyz' ? 0.5 : 0.1),
          xLabel: '波长 nm',
          xLabelOffset: 48,
          yLabel:
            kind === 'xyz'
              ? '配色函数值（等辐射通量）'
              : '配色函数值（原色单位）',
          yFormat: (v) => v.toFixed(1),
        });
        spectrumBand(ctx, f);
        if (range[0] < 0)
          polyline(
            ctx,
            f,
            [
              [380, 0],
              [780, 0],
            ],
            '#ffffff40',
            1,
          );
        cursor(ctx, f, lambda);
        if (showTen)
          curves.forEach((c, i) =>
            polyline(ctx, f, series(ten[i]), c.color + 'a0', 1.4, [5, 3]),
          );
        curves.forEach((c) => {
          polyline(ctx, f, series(c.values), c.color, 2);
          dot(ctx, f.sx(lambda), f.sy(at(c.values, lambda)), c.color);
        });
        curves.forEach((c, i) =>
          label(
            ctx,
            c.name,
            f.left + f.width - 70 + i * 22,
            f.top + 14,
            c.color,
            'left',
            14,
          ),
        );
        if (kind === 'rgb')
          label(
            ctx,
            '原色 700 / 546.1 / 435.8 nm',
            f.left + 8,
            f.top + 14,
            INK.text,
            'left',
            11,
          );
        plot.canvas.dataset.lambda = lambda.toFixed(0);
      },
      kind === 'xyz' ? 'CIE 1931 配色函数' : 'CIE 1931 RGB 配色函数',
    );
    const update = () => {
      const values = curves.map((c) => at(c.values, lambda));
      const xyz: Vec3 = [
        at(CMF.x, lambda),
        at(CMF.y, lambda),
        at(CMF.z, lambda),
      ];
      const [x, y] = xyzToXy(xyz);
      const uv = xyToUvPrime([x, y]);
      const tenValues = ten.map((values) => at(values, lambda)) as Vec3;
      const [x10, y10] = xyzToXy(tenValues);
      info.replaceChildren(
        el('strong', {}, `λ = ${lambda.toFixed(0)} nm`),
        readoutTable(
          kind === 'xyz' && showTen ? ['', '2°', '10°'] : ['', '值'],
          curves.map((c, i) =>
            kind === 'xyz' && showTen
              ? [c.name, values[i].toFixed(5), tenValues[i].toFixed(5)]
              : [c.name, values[i].toFixed(5)],
          ),
          kind === 'rgb' ? 8 : undefined,
        ),
        el(
          'span',
          {},
          `CIE 1931 XYZ · 2°　x ${x.toFixed(4)}  y ${y.toFixed(4)}`,
        ),
        el('span', {}, `u′ ${uv[0].toFixed(4)}  v′ ${uv[1].toFixed(4)}`),
        ...(showTen && kind === 'xyz'
          ? [el('span', {}, `10°：x ${x10.toFixed(4)}  y ${y10.toFixed(4)}`)]
          : []),
        swatch(
          '色样',
          chromaticityColor(xyz),
          `${displayName} · 负通道裁剪，最大线性通道归一为 1`,
        ),
      );
      plot.redraw();
    };
    const play = playback({
      id: 'lambda',
      label: '波长游标',
      min: 380,
      max: 780,
      step: 1,
      value: lambda,
      speed: 45,
      format: (v) => `${v.toFixed(0)} nm`,
      onChange: (v) => {
        lambda = v;
        update();
      },
    });
    controls.append(
      step(
        '',
        play.element,
        stepNote('或指向画布选波长', '轻点或横拖光谱选取波长'),
      ),
    );
    if (kind === 'xyz')
      controls.append(
        step(
          '',
          toggle('cmf-10', '叠加 CIE 1964 10°', false, (on) => {
            showTen = on;
            update();
          }),
        ),
      );
    const stopProbe = probe(plot.canvas, (p) => {
      if (!p || !lastFrame) return;
      play.pause();
      const value = Math.round(Math.min(Math.max(lastFrame.ix(p.x), 380), 780));
      play.set(value);
    });
    update();
    return () => {
      stopProbe();
      play.destroy();
      plot.destroy();
    };
  };
}

// ------------------------------------------------------------ blackbody
/** Wien displacement constant, nm·K (CODATA 2018). */
const WIEN = 2.897771955e6;
const locus = spectralLocus();
function blackbody({ host, controls, readout }: FigureContext) {
  let temperature = 3000;
  const reference = [2000, 3000, 4000, 5500, 6500, 10000];
  const info = el('div', { class: 'readout-list' });
  readout.append(info);
  const planck = Array.from({ length: 80 }, (_, i) =>
    xyzToXy(emissionToXYZ(blackbodySpd(1500 * (12000 / 1500) ** (i / 79)))),
  );
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      // A fixed scale allows comparison across temperatures, including
      // the 2000 K red tail (7.147 at 780 nm relative to 560 nm).
      const f = frame(width, height, LAMBDA, [0, 8], spectralPad);
      axes(ctx, f, {
        xTicks: ticks(400, 780, 50),
        yTicks: ticks(0, 8, 1),
        yFormat: (v) => v.toFixed(1),
        xLabel: '波长 nm',
        xLabelOffset: 48,
        yLabel: '相对辐射（560 nm = 1）',
      });
      spectrumBand(ctx, f);
      for (const t of reference)
        polyline(ctx, f, series(blackbodySpd(t)), '#ffffff1c', 1);
      const xyz = emissionToXYZ(blackbodySpd(temperature));
      const color = css(chromaticityColor(xyz));
      polyline(ctx, f, series(blackbodySpd(temperature)), color, 2.6);
      label(
        ctx,
        `${Math.round(temperature)} K`,
        f.left + 10,
        f.top + 14,
        INK.bright,
        'left',
        14,
      );
      // Inset: position on the Planckian locus.
      const size = Math.min(170, f.width * 0.32);
      const g = frame(
        size,
        size,
        [0, 0.8],
        [0, 0.9],
        { left: 0, right: 0, top: 0, bottom: 0 },
        true,
      );
      ctx.save();
      ctx.translate(f.left + 16, f.top + 34);
      ctx.fillStyle = '#161616e0';
      ctx.fillRect(-6, -6, size + 12, size + 12);
      polyline(ctx, g, [...locus, locus[0]], '#ffffff70', 1);
      polyline(ctx, g, planck, '#ffffffa0', 1.2);
      const [x, y] = xyzToXy(xyz);
      dot(ctx, g.sx(x), g.sy(y), color);
      ctx.restore();
      plot.canvas.dataset.temperature = temperature.toFixed(0);
    },
    '黑体辐射光谱',
  );
  const update = () => {
    const xyz = emissionToXYZ(blackbodySpd(temperature));
    const [x, y] = xyzToXy(xyz);
    const peak = WIEN / temperature;
    const result = cctDuv([x, y]);
    const uv = xyToUvPrime([x, y]);
    info.replaceChildren(
      el('strong', {}, `T = ${Math.round(temperature)} K`),
      el('span', {}, `${(1e6 / temperature).toFixed(1)} mired`),
      el(
        'span',
        {},
        `λmax ${peak.toFixed(0)} nm${peak > 780 || peak < 380 ? '（超出本图波长范围）' : ''}`,
      ),
      el('span', {}, `x ${x.toFixed(4)}  y ${y.toFixed(4)}`),
      el('span', {}, `u′ ${uv[0].toFixed(4)}  v′ ${uv[1].toFixed(4)}`),
      el(
        'span',
        {},
        result
          ? `CCT 反算 ${Math.round(result.cct)} K  Duv ${result.duv.toFixed(5)}`
          : 'CCT 超出计算范围（1000–100000 K）',
      ),
      swatch(
        '色度示意',
        chromaticityColor(xyz),
        `${displayName} · 负通道裁剪，最大线性通道归一为 1`,
      ),
    );
    plot.redraw();
  };
  const play = playback({
    id: 'temperature',
    label: '色温',
    min: 2000,
    max: 10000,
    step: 10,
    value: temperature,
    speed: 1600,
    bounce: true,
    format: (v) => `${Math.round(v)} K`,
    onChange: (v) => {
      temperature = v;
      update();
    },
  });
  controls.append(step('', play.element));
  update();
  return () => {
    play.destroy();
    plot.destroy();
  };
}

// ------------------------------------------------------- additive light mixture
function lightMixture({ host, controls, readout }: FigureContext) {
  const locus = spectralLocus();
  const pairs = [
    {
      id: 'spectral',
      name: '460 / 610 nm',
      lamps: ['460 nm', '610 nm'],
      xy: [locus[WAVELENGTHS.indexOf(460)], locus[WAVELENGTHS.indexOf(610)]],
    },
    {
      id: 'white',
      name: 'A / D65',
      lamps: ['标准光源 A', 'D65 日光'],
      xy: [xyzToXy(emissionToXYZ(A_SPD)), xyzToXy(emissionToXYZ(D65_SPD))],
    },
  ];
  let pair = pairs[0];
  let share = 50;
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      // Equal endpoint Y makes the slider a share of luminance. xy division comes after addition.
      const [a, b] = pair.xy.map((xy) => xyToXYZ(xy, 0.2));
      const mix = (t: number) =>
        a.map((v, i) => (1 - t) * v + t * b[i]) as Vec3;
      const stimuli = [a, mix(share / 100), b].map((xyz, i) => ({
        name: [pair.lamps[0], '混合光', pair.lamps[1]][i],
        xy: xyzToXy(xyz),
        Y: xyz[1],
        ...displayRgb(xyz),
      }));
      const f = frame(width, height - 62, [0, 0.8], [0, 0.9], undefined, true);
      axes(ctx, f, {
        xTicks: ticks(0, 0.8, 0.2),
        yTicks: ticks(0, 0.9, 0.2),
        xFormat: (v) => v.toFixed(1),
        yFormat: (v) => v.toFixed(1),
        xLabel: 'x',
        yLabel: 'y',
      });
      polyline(ctx, f, [...locus, locus[0]], INK.text, 1.2);
      polyline(ctx, f, pair.xy, INK.bright, 1.5);
      for (let i = 0; i <= 10; i++) {
        const [x, y] = xyzToXy(mix(i / 10));
        dot(ctx, f.sx(x), f.sy(y), INK.bright, 2.5);
      }
      for (const [i, xy] of pair.xy.entries()) {
        const right = xy[0] > pair.xy[1 - i][0];
        label(
          ctx,
          pair.lamps[i],
          f.sx(xy[0]) + (right ? 8 : -8),
          f.sy(xy[1]) - 12,
          INK.bright,
          right ? 'left' : 'right',
        );
      }
      const [x, y] = stimuli[1].xy;
      ctx.beginPath();
      ctx.arc(f.sx(x), f.sy(y), 8, 0, Math.PI * 2);
      ctx.fillStyle = css(stimuli[1].rgb);
      ctx.fill();
      ctx.strokeStyle = INK.bright;
      ctx.lineWidth = 2;
      ctx.stroke();

      const band = Math.min(width - 44, 540) / 3;
      stimuli.forEach((sample, i) => {
        const left = (width - 3 * band) / 2 + i * band;
        ctx.fillStyle = css(sample.rgb);
        ctx.fillRect(left + 1, height - 37, band - 2, 24);
        label(
          ctx,
          sample.name,
          left + band / 2,
          height - 49,
          INK.text,
          'center',
          12,
        );
      });
      const clipped = stimuli
        .filter((sample) => sample.clipped)
        .map((sample) => sample.name);
      readout.replaceChildren(
        readoutTable(
          ['光源', 'x', 'y', '相对 Y'],
          stimuli.map((sample) => [
            sample.name,
            ...sample.xy.map((v) => v.toFixed(4)),
            sample.Y.toFixed(2),
          ]),
        ),
        el(
          'p',
          { class: 'step-note' },
          clipped.length
            ? `${clipped.join('、')}超出 ${displayName}，预览色样已裁剪。色度图使用原始坐标。`
            : `三种色样均在 ${displayName} 显示范围内。`,
        ),
      );
    },
    'CIE xy 色度图中的双光源混合线及三个预览色样',
  );
  const balance = slider(
    'light-share',
    '第二光源占总亮度',
    share,
    0,
    100,
    1,
    (v) => {
      share = v;
      plot.redraw();
    },
    (v) => `${v}%`,
  );
  controls.append(
    step(
      '光源组合',
      segmented('光源组合', pairs, pair.id, (id) => {
        pair = pairs.find((item) => item.id === id)!;
        plot.redraw();
      }),
    ),
    step('', balance.element),
  );
  return () => plot.destroy();
}

// ------------------------------------------------------------ metamerism
function metamerism({ host, controls, readout }: FigureContext) {
  const { first, second } = metamericPair();
  let illuminant: 'd65' | 'a' = 'd65';
  const spd = () => (illuminant === 'd65' ? D65_SPD : A_SPD);
  const info = el('div', { class: 'readout-list' });
  readout.append(info);
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const f = frame(width, height, LAMBDA, [0, 1], spectralPad);
      const light = spd();
      const peak = Math.max(...light);
      ctx.fillStyle = '#ffffff0d';
      ctx.beginPath();
      ctx.moveTo(f.sx(380), f.sy(0));
      light.forEach((v, i) =>
        ctx.lineTo(f.sx(WAVELENGTHS[i]), f.sy((v / peak) * 0.95)),
      );
      ctx.lineTo(f.sx(780), f.sy(0));
      ctx.fill();
      axes(ctx, f, {
        xTicks: ticks(400, 780, 50),
        yTicks: ticks(0, 1, 0.2),
        xLabel: '波长 nm',
        xLabelOffset: 48,
        yLabel: '反射率',
        yFormat: (v) => v.toFixed(1),
      });
      spectrumBand(ctx, f);
      polyline(ctx, f, series(first), SERIES[3], 2.2);
      polyline(ctx, f, series(second), SERIES[5], 2.2);
      label(ctx, '样本 1', f.left + 10, f.top + 14, SERIES[3], 'left', 12);
      label(ctx, '样本 2', f.left + 70, f.top + 14, SERIES[5], 'left', 12);
      label(
        ctx,
        `灰底 · ${illuminant === 'd65' ? 'D65' : 'A'} 相对光谱（峰值 0.95）`,
        f.left + 130,
        f.top + 14,
        INK.text,
        'left',
        11,
      );
      plot.canvas.dataset.illuminant = illuminant;
    },
    '同色异谱样本的反射光谱',
  );
  const update = () => {
    const light = spd();
    const white = reflectanceToXYZ(
      WAVELENGTHS.map(() => 1),
      light,
    );
    const stimuli = [first, second].map((r) => reflectanceToXYZ(r, light));
    const [a, b] = stimuli.map((xyz) => bradford(xyz, white, D65));
    const delta = new Color('xyz-d65', a).deltaE2000(new Color('xyz-d65', b));
    const lightName = illuminant === 'd65' ? 'D65' : 'A';
    const xyText = (xyz: Vec3) =>
      xyzToXy(xyz)
        .map((v) => v.toFixed(4))
        .join(', ');
    info.replaceChildren(
      el(
        'strong',
        {},
        illuminant === 'd65' ? 'D65 日光下' : 'A 光源（白炽灯）下',
      ),
      swatch('样本 1', displayRgb(a).rgb),
      swatch('样本 2', displayRgb(b).rgb),
      el(
        'span',
        {},
        `ΔE2000 = ${delta.toFixed(delta < 0.01 ? 4 : 2)}（适配后，CIELAB D50）`,
      ),
      readoutTable(
        ['xy 色度', '样本 1', '样本 2'],
        [
          [`${lightName} 光源下`, ...stimuli.map(xyText)],
          ['适配到 D65 后', xyText(a), xyText(b)],
        ],
      ),
    );
    plot.redraw();
  };
  controls.append(
    step(
      '光源',
      segmented(
        '光源',
        [
          { id: 'd65', name: 'D65 日光' },
          { id: 'a', name: 'A 白炽灯' },
        ] as const,
        illuminant,
        (v) => {
          illuminant = v;
          update();
        },
      ),
    ),
  );
  update();
  return () => plot.destroy();
}

// ------------------------------------------------------------ TM-30
function binColor(angle: number) {
  // Display tint only: CIELAB hue at moderate lightness and chroma.
  return css(
    new Color('lch', [62, 42, (angle * 180) / Math.PI])
      .to('srgb')
      .toGamut()
      .coords.map((v) => v ?? 0) as Vec3,
  );
}
export function tm30Vectors(source: (typeof tm30.sources)[number]) {
  return source.reference.map((ref, j) => {
    const test = source.test[j];
    const norm = Math.hypot(ref[0], ref[1]);
    // Rcs,hj and Rhs,hj project the normalized displacement onto the
    // radial and tangential axes at the centre of the 22.5° hue bin.
    const angle = ((j + 0.5) * 2 * Math.PI) / 16;
    const base: [number, number] = [Math.cos(angle), Math.sin(angle)];
    return {
      base,
      test: [
        base[0] + (test[0] - ref[0]) / norm,
        base[1] + (test[1] - ref[1]) / norm,
      ] as [number, number],
    };
  });
}
function tm30Figure({ host, controls, readout }: FigureContext) {
  let source = tm30.sources[2];
  const info = el('div', { class: 'readout-list' });
  readout.append(info);
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const f = frame(
        width,
        height,
        [-1.45, 1.45],
        [-1.45, 1.45],
        { left: 20, right: 20, top: 20, bottom: 20 },
        true,
      );
      const cx = f.sx(0),
        cy = f.sy(0),
        r = f.sx(1) - cx;
      for (let j = 0; j < 16; j++) {
        const a0 = (j / 16) * Math.PI * 2,
          a1 = ((j + 1) / 16) * Math.PI * 2;
        ctx.fillStyle = binColor((a0 + a1) / 2);
        ctx.globalAlpha = 0.28;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r * 1.4, -a0, -a1, true);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ffffff90';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      const points = tm30Vectors(source);
      ctx.lineWidth = 1.4;
      for (const p of points) {
        ctx.strokeStyle = '#ffffffb0';
        ctx.beginPath();
        ctx.moveTo(f.sx(p.base[0]), f.sy(p.base[1]));
        ctx.lineTo(f.sx(p.test[0]), f.sy(p.test[1]));
        ctx.stroke();
      }
      polyline(
        ctx,
        f,
        [...points.map((p) => p.test), points[0].test],
        '#f05a5a',
        2.4,
      );
      for (const p of points)
        dot(ctx, f.sx(p.test[0]), f.sy(p.test[1]), '#f05a5a');
      label(
        ctx,
        '虚线圆：参考光源    红线：被测光源',
        f.left + 4,
        f.top + 10,
        INK.text,
        'left',
        11,
      );
      plot.canvas.dataset.source = source.id;
    },
    'TM-30 色矢量图',
  );
  const update = () => {
    const rcs = source.rcs;
    const worst = rcs.reduce(
      (best, v, i) => (Math.abs(v) > Math.abs(rcs[best]) ? i : best),
      0,
    );
    const pct = (v: number) =>
      `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}%`;
    info.replaceChildren(
      el('strong', {}, source.name),
      readoutTable(
        ['', '值'],
        [
          ['Rf', source.rf.toFixed(0)],
          ['Rg', source.rg.toFixed(0)],
          ['CCT', `${Math.round(source.cct)} K`],
          ['Duv', source.duv.toFixed(4)],
          ['Rcs,h1', pct(rcs[0])],
          [`Rcs,h${worst + 1}（|最大|）`, pct(rcs[worst])],
        ],
      ),
    );
    plot.redraw();
  };
  controls.append(
    step(
      '',
      select(
        '光源',
        tm30.sources.map((s) => ({ id: s.id, name: s.name })),
        source.id,
        (id) => {
          source = tm30.sources.find((s) => s.id === id)!;
          update();
        },
      ),
    ),
  );
  update();
  return () => plot.destroy();
}

// ------------------------------------------------------------ camera vs CMF
function solveFit(camera: {
  start: number;
  r: number[];
  g: number[];
  b: number[];
}) {
  const offset = (camera.start - 380) / 5;
  const cc: Mat3 = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    xc: Mat3 = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
  camera.r.forEach((_, i) => {
    const c: Vec3 = [camera.r[i], camera.g[i], camera.b[i]];
    const k = i + offset;
    const x: Vec3 = [CMF.x[k], CMF.y[k], CMF.z[k]];
    for (let p = 0; p < 3; p++)
      for (let q = 0; q < 3; q++) {
        cc[p][q] += c[p] * c[q];
        xc[p][q] += x[p] * c[q];
      }
  });
  const inverse = invert(cc);
  const M = xc.map((row) =>
    [0, 1, 2].map(
      (q) =>
        row[0] * inverse[0][q] +
        row[1] * inverse[1][q] +
        row[2] * inverse[2][q],
    ),
  ) as Mat3;
  let error = 0,
    total = 0;
  const channelError = [0, 0, 0],
    channelTotal = [0, 0, 0];
  const fitted = camera.r.map((_, i) => {
    const value = multiply(M, [camera.r[i], camera.g[i], camera.b[i]]);
    const k = i + offset;
    const target = [CMF.x[k], CMF.y[k], CMF.z[k]];
    value.forEach((v, axis) => {
      error += (v - target[axis]) ** 2;
      total += target[axis] ** 2;
      channelError[axis] += (v - target[axis]) ** 2;
      channelTotal[axis] += target[axis] ** 2;
    });
    return value;
  });
  return {
    M,
    fitted,
    offset,
    residual: Math.sqrt(error / total),
    channels: channelError.map((e, i) => Math.sqrt(e / channelTotal[i])),
  };
}
function cameraFigure({ host, controls, readout }: FigureContext) {
  const names = Object.keys(CAMERAS);
  let name = names[0];
  const info = el('div', { class: 'readout-list' });
  readout.append(info);
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const camera = CAMERAS[name];
      const fit = solveFit(camera);
      const half = (height - 10) / 2;
      const top = frame(width, half, LAMBDA, [0, 1.05], {
        ...spectralPad,
        bottom: 30,
      });
      const peak = Math.max(...camera.r, ...camera.g, ...camera.b);
      axes(ctx, top, {
        xTicks: ticks(400, 780, 50),
        yTicks: ticks(0, 1, 0.5),
        yLabel: '相机灵敏度（归一）',
        yFormat: (v) => v.toFixed(1),
      });
      (['r', 'g', 'b'] as const).forEach((c, i) =>
        polyline(
          ctx,
          top,
          series(
            camera[c].map((v) => v / peak),
            camera.start,
          ),
          SERIES[i],
          2,
        ),
      );
      label(ctx, name, top.left + 10, top.top + 14, INK.bright, 'left', 12);
      ctx.save();
      ctx.translate(0, half + 10);
      const all = [...CMF.x, ...CMF.y, ...CMF.z];
      const bottom = frame(
        width,
        half,
        LAMBDA,
        [Math.min(0, ...fit.fitted.flat()) - 0.05, Math.max(...all) * 1.08],
        spectralPad,
      );
      axes(ctx, bottom, {
        xTicks: ticks(400, 780, 50),
        yTicks: ticks(0, bottom.y[1], 0.5),
        xLabel: '波长 nm',
        xLabelOffset: 48,
        yLabel: '配色函数',
        yFormat: (v) => v.toFixed(1),
      });
      spectrumBand(ctx, bottom);
      [CMF.x, CMF.y, CMF.z].forEach((values, i) => {
        polyline(ctx, bottom, series(values), SERIES[i] + '90', 1.6);
        polyline(
          ctx,
          bottom,
          fit.fitted.map(
            (v, k) => [camera.start + k * 5, v[i]] as [number, number],
          ),
          SERIES[i],
          2.2,
          [6, 4],
        );
      });
      label(
        ctx,
        '细实线：CIE x̄ȳz̄    虚线：相机灵敏度的最佳 3×3 线性组合',
        bottom.left + 10,
        bottom.top + 14,
        INK.text,
        'left',
        11,
      );
      ctx.restore();
      plot.canvas.dataset.camera = name;
    },
    '相机光谱灵敏度与人眼配色函数',
  );
  const update = () => {
    const camera = CAMERAS[name];
    const fit = solveFit(camera);
    info.replaceChildren(
      el('strong', {}, name),
      el(
        'span',
        {},
        `拟合范围 ${camera.start}–${camera.start + (camera.r.length - 1) * 5} nm。Sigma 取 400–680 nm，其余三台取 380–780 nm。`,
      ),
      readoutTable(
        ['', '相对 RMS 残差'],
        [
          ['x̄', `${(fit.channels[0] * 100).toFixed(1)}%`],
          ['ȳ', `${(fit.channels[1] * 100).toFixed(1)}%`],
          ['z̄', `${(fit.channels[2] * 100).toFixed(1)}%`],
          ['合计', `${(fit.residual * 100).toFixed(1)}%`],
        ],
      ),
    );
    plot.redraw();
  };
  controls.append(
    step(
      '相机',
      segmented(
        '相机',
        names.map((n) => ({ id: n, name: n.replace(/ \(.+\)$/, '') })),
        name,
        (v) => {
          name = v;
          update();
        },
      ),
    ),
  );
  update();
  return () => plot.destroy();
}

const figures: FigureDef[] = [
  {
    id: 'cmf',
    conditions: 'CIE 1931 2° · 可叠加 CIE 1964 10° · 380–780 nm / 5 nm',
    reading:
      '三条曲线给出等辐射通量单色刺激的配色函数值 x̄、ȳ、z̄。移动竖直游标可查看所选波长的数值、色度和色样。',
    grade: 'reference',
    highlight:
      '理解片场光源的颜色与亮度，需要看光谱如何经标准观察者加权成 XYZ。移动读数可比较不同波长的贡献；2° 的 ȳ 对应光度函数 V(λ)。这些曲线描述人眼配色参照，摄影机感光响应需另看「相机灵敏度与 Luther 条件」。',
    provenance: {
      data: 'CIE 1931 2° 与 CIE 1964 10° 标准观察者（Colour Science 0.4.4）',
      domain: '线性插值读取 5 nm 网格之间的波长',
      approximation: `色样在 ${displayName} 线性通道中先裁剪负值，再将最大值归一为 1`,
      reference: 'CIE 015:2018',
    },
    mount: cmfFigure('xyz'),
  },
  {
    id: 'rgb-cmf',
    conditions: 'Wright & Guild 1931 · 2° · 原色 700 / 546.1 / 435.8 nm',
    reading:
      '三条曲线给出用 700 / 546.1 / 435.8 nm 三个原色匹配单色光所需的量 r̄、ḡ、b̄。红色底标出负值区域。所选波长的 xy、u′v′ 和色样由同波长的 CIE 1931 2° XYZ 配色函数求得。',
    grade: 'reference',
    highlight:
      '高饱和灯光在监视器上可能无法原样重现，三原色配色实验能解释这种范围限制。这里部分波长需要负的配色系数，说明给定三个真实原色无法用全正混合匹配全部光谱色。曲线属于 Wright–Guild 实验原色，并非某款监视器或摄影机的 RGB 响应。',
    provenance: {
      data: 'Wright & Guild 1931 2° RGB CMFs（Colour Science 0.4.4）',
      domain: '原色单位按 CIE 1931 约定（等能白下三刺激值相等）',
      reference: 'CIE 1931；Wright 1928–29；Guild 1931',
    },
    mount: cmfFigure('rgb'),
  },
  {
    id: 'blackbody',
    conditions: 'Planck · c₂ = 1.4388×10⁻² m·K · 560 nm 归一 · 2000–10000 K',
    reading:
      '亮色曲线是当前温度下黑体的光谱（560 nm 处归一为 1），淡色曲线是六个参考温度；小图里的点是该温度在 xy 色度图普朗克轨迹上的位置。',
    grade: 'reference',
    highlight:
      '滑块按开尔文等距取值，同样的温差在高色温端产生更小的色度位移。读数同时给出倒色温 mired = 10⁶/T。各温度曲线在 560 nm 归一，可用来比较光谱形状。',
    provenance: {
      data: '普朗克公式直接计算',
      domain:
        'CIE 1931 2°；色度由 380–780 nm / 5 nm 积分；CCT 反算用 CIE 1960 uv 最近点',
      reference: 'CIE 015:2018（c₂ 取 ITS-90 值）',
    },
    mount: blackbody,
  },
  {
    id: 'light-mixture',
    conditions: 'CIE 1931 2° · 380–780 nm / 5 nm · 固定总亮度 Y = 0.20',
    reading:
      '直线连接两盏灯的色度，小点按每 10% 的亮度占比取样。圆圈标出当前配比，下方中间色样为混合光，两侧为单灯参照。',
    grade: 'reference',
    highlight:
      '让 460 nm 与 610 nm 两束光各贡献一半亮度，混合色度仍更接近蓝光端。移动滑块可以看出，同样增加一成亮度占比，色度点移动的距离取决于当前配比。',
    provenance: {
      data: 'CIE 1931 2° 配色函数及 A、D65 光谱，采用项目内的 Colour Science 数据。',
      domain:
        '两端分别归一到相对 Y = 0.20，按亮度占比在线性 XYZ 中加权，再求 xy。',
      approximation:
        '两条单色谱线为理想刺激。预览色样按显示色域裁剪，数值使用裁剪前的 XYZ。',
      reference: 'CIE 015:2018，Colorimetry，第 4 版。',
    },
    mount: lightMixture,
  },
  {
    id: 'metamerism',
    conditions: 'D65 ↔ A · Bradford 适配到 D65 · ΔE2000',
    reading:
      '橙、青曲线是两个样本的反射率，灰色底是当前光源的相对光谱。读数表列出当前照明下的 xy 和适配到 D65 后的 xy，色样使用适配结果。',
    grade: 'illustrative',
    highlight:
      '换景或换灯后，原本相近的戏服、道具颜色可能难以重新匹配。这里用两条构造反射率演示：它们在 D65 下同色，换成 A 光源后出现差异，即使适配到共同白点也不消失。ΔE00 描述这对样本的差异，不代表实测戏服或具体摄影机。',
    provenance: {
      data: '构造光谱，不是实测材料',
      domain:
        'CIE 1931 2°。当前光源下的 XYZ 以完美漫反射体 Y = 1 归一。色样经 Bradford 适配至 D65，ΔE₀₀ 由适配结果转入 D50 CIELAB 计算。',
      reference: 'Wyszecki & Stiles, Color Science, 2nd ed.（metameric black）',
    },
    mount: metamerism,
  },
  {
    id: 'tm30',
    conditions: 'ANSI/IES TM-30-18 · 99 CES · CAM02-UCS · 16 色相区间',
    reading:
      '白线从虚线圆上各色相区间的中心出发，表示样本从参考光源到被测光源的平均位移。沿起点半径向外的分量表示色度增加，沿切线的分量表示色相偏移。红色折线连接各终点。',
    grade: 'reference',
    highlight:
      '为布景与服装选灯时，除了色温，还可观察各色相区间相对参考光源的变化。线段表示 99 个样本分组后的平均偏移，Rf 与 Rg 分别概括保真度和色域变化。TM-30 基于人眼色貌模型；这些数值不等于某台电影摄影机的还原误差。',
    provenance: {
      data: '99 条 CES 光谱与各光源 SPD，Colour Science 0.4.4 离线计算',
      domain:
        'CCT 与 Duv 使用 CIE 1931 2°。显色评价使用 CIE 1964 10° 与 CAM02-UCS，参考光源按 CCT 取黑体或 CIE D 系列（4000–5000 K 混合）。',
      approximation: '扇区底色仅示意',
      reference: 'ANSI/IES TM-30-18',
    },
    mount: tm30Figure,
  },
  {
    id: 'luther',
    conditions: 'rawtoaces-data 与 NPL 实测灵敏度 · 对 x̄ȳz̄ 的最小二乘 3×3 拟合',
    reading:
      '上图是相机三个通道的实测光谱灵敏度。下图细实线是 CIE x̄ȳz̄，虚线是用一个 3×3 矩阵从相机灵敏度组合出的最佳近似。残差读数给出两者的差距。',
    grade: 'reference',
    highlight:
      '四台都不满足 Luther–Ives 条件，合计残差相近，误差却落在不同通道：ARRI D21 的 x̄、ȳ 残差在四台中最低，z̄ 最高；Sony α7S III 与 Nikon 5100 的三通道残差几乎一致。两台摄影机各自经 3×3 进入同一 XYZ／ACES 后，剩余误差方向不同，多机匹配不能只靠输入矩阵。',
    provenance: {
      data: 'ARRI D21（scitech，2017）、Sony α7S III（Weta Digital physlight，2025）：AMPAS rawtoaces-data，Apache-2.0；Nikon 5100、Sigma SD Merrill：NPL（Colour Science 0.4.4）',
      domain: '逐波长、等权最小二乘；目标为 CIE 1931 2°',
      approximation:
        '光谱拟合不等于实际相机矩阵（后者按训练色样与光源优化）；D21 是 ALEXA 之前的机型，α7S III 为无反相机，均不代表 ALEXA／VENICE 系列的响应；Sigma SD Merrill 仅 400–680 nm，在测量范围内拟合',
      reference: 'Luther 1927；Ives 1915',
    },
    mount: cameraFigure,
  },
];
export const groups: FigureGroup[] = [{ figures }];
