import { displayName } from '../display';
import Color from 'colorjs.io';
import tm30 from '../data/tm30.json' with { type: 'json' };
import { button, el, slider, toggle } from '../dom';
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
  blackbodyXy,
  CAMERAS,
  cctDuv,
  D65_SPD,
  emissionToXYZ,
  metamericPair,
  OBSERVER_1931,
  OBSERVER_1964,
  reflectanceToXYZ,
  RGB_CMF,
  spectralLocus,
  WAVELENGTHS,
  xyToUvPrime,
} from '../science/spectral';
import type { FigureContext, FigureDef, FigureGroup } from './page';
import {
  axes,
  chromaticityColor,
  createCanvas,
  css,
  displayRgb,
  formatReadout,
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
// Only the display window is narrower than the observer tables. Keep their
// original 1 nm samples for both the curves and the selected wavelength.
const observerWindow = (observer: typeof OBSERVER_1931) =>
  observer.xyz.slice(
    LAMBDA[0] - observer.start,
    LAMBDA[1] - observer.start + 1,
  ) as Vec3[];
const twoDegree = observerWindow(OBSERVER_1931);
const tenDegree = observerWindow(OBSERVER_1964);
const series = (values: number[], start = 380, step = 5) =>
  values.map((v, i) => [start + i * step, v] as [number, number]);
// The historical CIE RGB table is only available on a 5 nm grid.
const rgbCmfAt = (values: number[], lambda: number) => {
  const p = (lambda - LAMBDA[0]) / 5;
  const i = Math.min(Math.floor(p), values.length - 2);
  return values[i] + (values[i + 1] - values[i]) * (p - i);
};
const spectralColors = twoDegree.map((xyz) => css(chromaticityColor(xyz)));
function spectrumBand(ctx: CanvasRenderingContext2D, f: Frame) {
  const y = f.top + f.height + 22,
    h = 5;
  twoDegree.forEach((xyz, i) => {
    const w = LAMBDA[0] + i;
    const brightness = Math.min(xyz[1] * 3, 1);
    ctx.globalAlpha = 0.25 + 0.75 * brightness;
    ctx.fillStyle = spectralColors[i];
    ctx.fillRect(f.sx(w - 0.5), y, f.sx(w + 0.5) - f.sx(w - 0.5) + 0.5, h);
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
        ? ['x̄', 'ȳ', 'z̄'].map((name, i) => ({
            name,
            values: twoDegree.map((xyz) => xyz[i]),
            color: SERIES[i],
          }))
        : [
            { name: 'r̄', values: RGB_CMF.r, color: SERIES[0] },
            { name: 'ḡ', values: RGB_CMF.g, color: SERIES[1] },
            { name: 'b̄', values: RGB_CMF.b, color: SERIES[2] },
          ];
    const ten = [0, 1, 2].map((i) => tenDegree.map((xyz) => xyz[i]));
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
    const curveValue = (values: number[]) =>
      kind === 'xyz' ? values[lambda - LAMBDA[0]] : rgbCmfAt(values, lambda);
    const paths = curves.map((c) =>
      series(c.values, LAMBDA[0], kind === 'xyz' ? 1 : 5),
    );
    const tenPaths = ten.map((values) => series(values, LAMBDA[0], 1));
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
            polyline(ctx, f, tenPaths[i], c.color + 'a0', 1.4, [5, 3]),
          );
        curves.forEach((c, i) => {
          polyline(ctx, f, paths[i], c.color, 2);
          dot(ctx, f.sx(lambda), f.sy(curveValue(c.values)), c.color);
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
      const values = curves.map((c) => curveValue(c.values));
      const xyz = twoDegree[lambda - LAMBDA[0]];
      const [x, y] = xyzToXy(xyz);
      const uv = xyToUvPrime([x, y]);
      const tenValues = tenDegree[lambda - LAMBDA[0]];
      const [x10, y10] = xyzToXy(tenValues);
      info.replaceChildren(
        el(
          'strong',
          {},
          `λ = ${lambda} nm${kind === 'rgb' && lambda % 5 !== 0 ? ' · RGB 插值' : ''}`,
        ),
        readoutTable(
          kind === 'xyz' && showTen ? ['', '2°', '10°'] : ['', '值'],
          curves.map((c, i) =>
            kind === 'xyz' && showTen
              ? [c.name, formatReadout(values[i], 5), tenValues[i].toFixed(5)]
              : [c.name, formatReadout(values[i], 5)],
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
  const reference = [2000, 3000, 4000, 5500, 6500, 10000].map((t) =>
    series(blackbodySpd(t)),
  );
  const info = el('div', { class: 'readout-list' });
  readout.append(info);
  const planck = Array.from({ length: 80 }, (_, i) =>
    blackbodyXy(1500 * (12000 / 1500) ** (i / 79)),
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
      for (const curve of reference) polyline(ctx, f, curve, '#ffffff1c', 1);
      const xy = blackbodyXy(temperature);
      const color = css(chromaticityColor(xyToXYZ(xy)));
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
      const [x, y] = xy;
      dot(ctx, g.sx(x), g.sy(y), color);
      ctx.restore();
      plot.canvas.dataset.temperature = temperature.toFixed(0);
    },
    '黑体辐射光谱',
  );
  const update = () => {
    const [x, y] = blackbodyXy(temperature);
    const peak = WIEN / temperature;
    const result = cctDuv([x, y]);
    const uv = xyToUvPrime([x, y]);
    info.replaceChildren(
      el('strong', {}, `T = ${Math.round(temperature)} K`),
      readoutTable(
        ['参数', '读数', '单位'],
        [
          ['倒色温', (1e6 / temperature).toFixed(1), 'mired'],
          ['峰值波长 λmax', peak.toFixed(0), 'nm'],
          ['反算 CCT', result ? String(Math.round(result.cct)) : '—', 'K'],
          ['Duv', result ? formatReadout(result.duv, 5) : '—', '—'],
        ],
      ),
      el(
        'span',
        { class: 'muted' },
        peak > 780 || peak < 380
          ? '峰值超出本图波长范围'
          : '峰值在本图波长范围内',
      ),
      readoutTable(
        ['色度', '横坐标', '纵坐标'],
        [
          ['x · y', x.toFixed(4), y.toFixed(4)],
          ['u′ · v′', uv[0].toFixed(4), uv[1].toFixed(4)],
        ],
      ),
      swatch(
        '色度示意',
        chromaticityColor(xyToXYZ([x, y])),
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
  controls.append(
    step('', play.element),
    step(
      '常用色温',
      el(
        'div',
        { class: 'segmented' },
        ...[3200, 5600, 6500].map((k) =>
          button(
            `${k} K`,
            () => {
              play.pause();
              play.set(k);
            },
            { class: 'segment' },
          ),
        ),
      ),
    ),
  );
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
    // TM-30 §4.5 locates the arrow at the mean reference CES hue; the
    // nominal bin centre is used for the separate Rcs/Rhs projections.
    const angle = (source.referenceHue[j] * Math.PI) / 180;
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
  let view: 'vector' | 'spectrum' = 'vector';
  let bin = 0;
  const info = el('div', { class: 'readout-list' });
  readout.append(info);
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      plot.canvas.dataset.source = source.id;
      plot.canvas.dataset.view = view;
      if (view === 'spectrum') {
        const peak = Math.max(...source.spd, ...source.referenceSpd);
        const tick = peak > 5 ? 2 : 0.5;
        const top = Math.ceil(peak / tick) * tick;
        const f = frame(width, height, LAMBDA, [0, top], spectralPad);
        axes(ctx, f, {
          xTicks: ticks(400, 780, 50),
          yTicks: ticks(0, top, tick),
          xLabel: '波长 nm',
          xLabelOffset: 48,
          yLabel: '相对光谱功率',
        });
        spectrumBand(ctx, f);
        polyline(ctx, f, series(source.referenceSpd), INK.bright, 1.7, [5, 4]);
        polyline(ctx, f, series(source.spd), SERIES[0], 2.2);
        label(ctx, '实线：被测光源   虚线：参考光源', f.left + 6, f.top + 12);
        return;
      }
      const f = frame(
        width,
        height,
        [-1.5, 1.5],
        [-1.5, 1.5],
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
      polyline(
        ctx,
        f,
        [...points.map((p) => p.test), points[0].test],
        '#f05a5a',
        2.4,
      );
      for (const [j, p] of points.entries()) {
        const x = f.sx(p.test[0]),
          y = f.sy(p.test[1]);
        const dx = x - f.sx(p.base[0]),
          dy = y - f.sy(p.base[1]);
        const length = Math.hypot(dx, dy);
        ctx.strokeStyle = j === bin ? INK.bright : '#ffffffb0';
        ctx.lineWidth = j === bin ? 2 : 1.4;
        ctx.beginPath();
        ctx.moveTo(x - dx, y - dy);
        ctx.lineTo(x, y);
        // Near-zero shifts (notably illuminant A) have no drawable direction.
        if (length >= 5) {
          const size = Math.min(6, length / 2) / length;
          ctx.lineTo(x - size * (dx + dy * 0.5), y - size * (dy - dx * 0.5));
          ctx.moveTo(x, y);
          ctx.lineTo(x - size * (dx - dy * 0.5), y - size * (dy + dx * 0.5));
        }
        ctx.stroke();
      }
      const selected = points[bin];
      ctx.strokeStyle = INK.bright;
      ctx.lineWidth = 2;
      ctx.strokeRect(
        f.sx(selected.base[0]) - 3,
        f.sy(selected.base[1]) - 3,
        6,
        6,
      );
      label(
        ctx,
        `h${bin + 1}`,
        f.sx(selected.base[0] * 1.18),
        f.sy(selected.base[1] * 1.18),
        INK.bright,
        'center',
      );
      label(
        ctx,
        '虚线圆：参考光源    红线：被测光源',
        f.left + 4,
        f.top + 10,
        INK.text,
        'left',
        11,
      );
    },
    'TM-30 光源比较，色矢量和等亮光谱',
  );
  const binControl = step(
    '',
    select(
      '色相区间',
      source.rcs.map((_, j) => ({
        id: String(j),
        name: `h${j + 1} · ${22.5 * j}–${22.5 * (j + 1)}°`,
      })),
      String(bin),
      (v) => {
        bin = Number(v);
        update();
      },
    ),
  );
  const update = () => {
    const rcs = source.rcs;
    const worst = rcs.reduce(
      (best, v, i) => (Math.abs(v) > Math.abs(rcs[best]) ? i : best),
      0,
    );
    const pct = (v: number) => `${formatReadout(v, 1, true)}%`;
    info.replaceChildren(
      el('strong', {}, source.name),
      readoutTable(
        ['', '值'],
        [
          ['Rf', source.rf.toFixed(0)],
          ['Rg', source.rg.toFixed(0)],
          ['CCT', `${Math.round(source.cct)} K`],
          ['Duv', formatReadout(source.duv)],
          [`Rcs,h${worst + 1}（|最大|）`, pct(rcs[worst])],
        ],
      ),
      view === 'vector'
        ? readoutTable(
            [`选中 h${bin + 1}`, '值'],
            [
              ['参考样本数', String(source.counts[bin])],
              ['参考平均色相', `${source.referenceHue[bin].toFixed(2)}°`],
              ['局部色度偏移 Rcs', pct(rcs[bin])],
              ['局部色相偏移 Rhs', formatReadout(source.rhs[bin])],
            ],
          )
        : el(
            'span',
            { class: 'muted' },
            '380–780 nm，5 nm 采样。两条光谱按 CIE 1931 ȳ 加权到相同的相对 Y；曲线高度保留谱峰之间的比例。',
          ),
    );
    binControl.hidden = view !== 'vector';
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
    step(
      '图形',
      segmented(
        'TM-30 图形',
        [
          { id: 'vector', name: '色矢量' },
          { id: 'spectrum', name: '等亮光谱' },
        ] as const,
        view,
        (v) => {
          view = v;
          update();
        },
      ),
    ),
    binControl,
  );
  update();
  return () => plot.destroy();
}

// ------------------------------------------------------------ camera vs CMF
export function fitCameraSensitivity(
  camera: (typeof CAMERAS)[string],
  commonGrid: boolean,
) {
  // The common grid is the intersection of the published wavelength tables.
  // The original instrument sampling may differ from the delivered data.
  const samples = camera.r.flatMap((r, i) => {
    const nm = camera.start + i * camera.step;
    if (commonGrid && (nm < 400 || nm > 680 || (nm - 400) % 10 !== 0))
      return [];
    return [
      {
        nm,
        sensor: [r, camera.g[i], camera.b[i]] as Vec3,
        observer: twoDegree[nm - LAMBDA[0]],
      },
    ];
  });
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
  samples.forEach(({ sensor: c, observer: x }) => {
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
  const fitted = samples.map(({ nm, sensor, observer: target }) => {
    const value = multiply(M, sensor);
    value.forEach((v, axis) => {
      error += (v - target[axis]) ** 2;
      total += target[axis] ** 2;
      channelError[axis] += (v - target[axis]) ** 2;
      channelTotal[axis] += target[axis] ** 2;
    });
    return { nm, value };
  });
  return {
    fitted,
    residual: Math.sqrt(error / total),
    channels: channelError.map((e, i) => Math.sqrt(e / channelTotal[i])),
  };
}
function cameraFigure({ host, controls, readout }: FigureContext) {
  // Preserve Colour's dataset keys and show the camera model with its usual spelling.
  const choices = Object.keys(CAMERAS).map((id) => ({
    id,
    name: id.replace('SDMerill', 'SD Merrill').replace(/ \(.+\)$/, ''),
  }));
  let choice = choices[0];
  let commonGrid = false;
  let fit: ReturnType<typeof fitCameraSensitivity>;
  const info = el('div', { class: 'readout-list' });
  readout.append(info);
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const camera = CAMERAS[choice.id];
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
      (['r', 'g', 'b'] as const).forEach((c, i) => {
        const samples = series(
          camera[c].map((v) => v / peak),
          camera.start,
          camera.step,
        );
        polyline(ctx, top, samples, SERIES[i], 1.4);
        for (const [nm, value] of samples)
          dot(ctx, top.sx(nm), top.sy(value), SERIES[i], 1.6);
      });
      label(
        ctx,
        choice.name,
        top.left + 10,
        top.top + 14,
        INK.bright,
        'left',
        12,
      );
      ctx.save();
      ctx.translate(0, half + 10);
      const all = twoDegree.flat();
      const bottom = frame(
        width,
        half,
        LAMBDA,
        [
          Math.min(0, ...fit.fitted.flatMap((p) => p.value)) - 0.05,
          Math.max(...all) * 1.08,
        ],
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
      [0, 1, 2].forEach((i) => {
        polyline(
          ctx,
          bottom,
          series(
            twoDegree.map((xyz) => xyz[i]),
            LAMBDA[0],
            1,
          ),
          SERIES[i] + '90',
          1.6,
        );
        polyline(
          ctx,
          bottom,
          fit.fitted.map((p) => [p.nm, p.value[i]]),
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
      plot.canvas.dataset.camera = choice.id;
    },
    '相机光谱灵敏度与人眼配色函数',
  );
  const update = () => {
    const camera = CAMERAS[choice.id];
    fit = fitCameraSensitivity(camera, commonGrid);
    info.replaceChildren(
      el('strong', {}, choice.name),
      el(
        'span',
        {},
        `拟合范围 ${fit.fitted[0].nm}–${fit.fitted[fit.fitted.length - 1].nm} nm · ${commonGrid ? 10 : camera.step} nm 间隔 · ${fit.fitted.length} 个${commonGrid ? '共同网格' : '原表'}采样点`,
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
      segmented('相机', choices, choice.id, (v) => {
        choice = choices.find((c) => c.id === v)!;
        update();
      }),
    ),
    step(
      '拟合取样',
      segmented(
        '拟合取样',
        [
          { id: 'native', name: '各机原表网格' },
          { id: 'common', name: '四机共同网格' },
        ] as const,
        'native',
        (v) => {
          commonGrid = v === 'common';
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
    conditions: 'CIE 1931 2° · 可叠加 CIE 1964 10° · 380–780 nm / 1 nm',
    reading:
      '三条曲线给出等辐射通量单色刺激的配色函数值 x̄、ȳ、z̄。移动竖直游标可查看所选波长的数值、色度和色样。',
    grade: 'reference',
    highlight:
      '标准观察者描述人眼配色，摄影机的响应可对照「相机灵敏度与 Luther 条件」。将游标移到 517 nm，叠加 10° 曲线，比较两种视场对同一波长的加权。光源的光谱经配色函数加权积分得到 XYZ，2° 的 ȳ 对应光度函数 V(λ)。',
    provenance: {
      method: '数值抽查',
      verification:
        '380–780 nm 共 401 个波长。核对 418、442、498、517 nm 的配色函数或色度读数，覆盖两个视场。',
      data: 'CIE 1931 2° 与 CIE 1964 10° 标准观察者（Colour Science 0.4.4）',
      domain:
        '曲线和读数直接使用 1 nm 表值。CIE 1964 原表中从 560 nm 起缺省的 z̄₁₀，沿用 Colour 的零值约定。',
      approximation: `色样在 ${displayName} 线性通道中先裁剪负值，再将最大值归一为 1`,
      reference: 'CIE 015:2018',
      links: [
        {
          label: 'CIE 1931 2° · 1 nm 原表',
          href: 'https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer',
        },
        {
          label: 'CIE 1964 10° · 1 nm 原表',
          href: 'https://cie.co.at/datatable/cie-1964-colour-matching-functions-10-degree-observer',
        },
      ],
    },
    mount: cmfFigure('xyz'),
  },
  {
    id: 'rgb-cmf',
    conditions:
      'CIE 1931 RGB · 2° · 标准基色 700 / 546.1 / 435.8 nm · RGB 原表 5 nm',
    reading:
      '三条曲线给出用 700 / 546.1 / 435.8 nm 三个原色匹配单色光所需的量 r̄、ḡ、b̄。红色底标出负值区域。所选波长的 xy、u′v′ 和色样由同波长的 CIE 1931 2° XYZ 配色函数求得。',
    grade: 'reference',
    highlight:
      '某个基色的配色量为负，表示匹配时要把它加到待匹配光一侧。沿红色底标出的区域移动游标，观察哪个通道变号。这里将 Wright 和 Guild 的实验结果换算到 CIE 1931 RGB 的三个标准基色。',
    provenance: {
      method: '数值抽查',
      verification:
        '517 nm 的 RGB 读数来自插值，520 nm 直接取表值。在 517 nm 与 XYZ 图核对色度和预览色样。',
      data: 'Wright & Guild 1931 2° RGB CMFs（Colour Science 0.4.4）',
      approximation:
        'RGB 函数在 5 nm 表值间线性插值。色度和色样直接读取 1 nm 的 CIE 1931 XYZ 表。',
      domain:
        'Wright 仪器使用 650、530、460 nm。标准化后采用 700、546.1、435.8 nm，基色单位使等能白的三个刺激值相等。',
      reference: 'CIE 1931；Broadbent 2004，doi:10.1002/col.20020',
      links: [
        {
          label: 'Broadbent · 从原实验到 CIE RGB',
          href: 'https://doi.org/10.1002/col.20020',
        },
      ],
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
      '色温同样增加 1000 K，高色温端的色度位移更小。分别从 3000 K 和 8000 K 向上调 1000 K，比较小图中的位移与倒色温变化。滑块按开尔文等距取值，倒色温 mired = 10⁶/T。各曲线在 560 nm 归一，适合比较光谱形状。',
    provenance: {
      method: '独立数值对照',
      verification:
        '用 Colour Science 0.4.4 的黑体光谱积分核对普朗克轨迹，x、y 各分量的绝对容差为 10⁻⁹。另检查轨迹上的色温反算及范围两端。',
      data: '普朗克公式直接计算',
      domain:
        '光谱曲线显示 380–780 nm，每 5 nm 取样。色度与 CCT 采用完整 360–830 nm、1 nm 的 CIE 1931 2° 观察者，CCT 取 CIE 1960 uv 最近点。',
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
      '让 460 nm 与 610 nm 两束光各贡献一半亮度，混合色度仍更接近蓝光端。把第二光源的亮度占比从 0% 调到 100%，比较每增加一成时色度点的移动距离。亮度占比控制 XYZ 的混合权重，转换为 xy 时还要除以 X + Y + Z。',
    provenance: {
      method: '数值抽查',
      verification:
        '按 CIE 1931 2° 表值核对 460 nm、610 nm 两端及等亮混合点。各贡献一半时，xy 约为 (0.1866, 0.0546)，Y = 0.20。',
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
      '在 D65 下同色的两件道具，换成 A 光源后可能出现色差。切换光源，比较适配到同一白点后的 ΔE₀₀。两条反射率曲线不同，换灯后各波段的贡献也会改变。这里的色差只描述这对构造样本。',
    provenance: {
      method: '性质验证',
      verification:
        '两条反射率都在 0–1 内。D65 下两组 XYZ 各分量相差不超过 10⁻¹²，光源 A 下至少一个分量相差大于 0.005。',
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
      '方框标记所选分区的起点，方向取该区参考样本的平均色相角。箭头指向被测光源的终点，红线连成轮廓。切换「等亮光谱」可比较这对光源的光谱。',
    grade: 'reference',
    highlight:
      '为服装或布景选灯时，分区箭头能指出哪些色相偏移更明显。比较 FL11 与参考光源的等亮光谱，再看 16 个色相区间的读数。Rf 概括整体保真度，Rg 概括色域面积。',
    provenance: {
      method: '数值抽查',
      verification:
        '检查 99 个样本的分区计数、矢量投影和光谱等亮归一。按式 58–59 复核 HP1 的 h13，5 个样本的参考平均色相为 287.0294°。',
      data: '99 条 CES 光谱与各光源 SPD，Colour Science 0.4.4 离线计算',
      domain:
        'CCT 与 Duv 使用 CIE 1931 2°。显色评价使用 CIE 1964 10° 与 CAM02-UCS，参考光源按 CCT 取黑体或 CIE D 系列（4000–5000 K 混合）。Rcs、Rhs 将归一化位移投影到扇区中线的径向与切向。Rcs 用百分数，Rhs 无量纲。',
      approximation: '扇区底色仅示意',
      reference: 'ANSI/IES TM-30-18 §4.5–4.7，色矢量起点见式 58–59',
      links: [
        {
          label: 'IES · TM-30-18 方法说明',
          href: 'https://ies.org/advocacy/ps-11-18/',
        },
        {
          label: 'PNNL · 光谱与显色计算器',
          href: 'https://spectralcalculator.pnnl.gov/',
        },
      ],
    },
    mount: tm30Figure,
  },
  {
    id: 'luther',
    conditions:
      'rawtoaces-data 与 NPL 光谱灵敏度表 · 对 x̄ȳz̄ 的最小二乘 3×3 拟合',
    reading:
      '上图的点对应相机原表中的波长，连线便于跟踪各通道。下图细实线是 CIE 配色函数，虚线是用 3×3 矩阵拟合的结果。切换取样方式可按同一批波长比较相机。',
    grade: 'reference',
    highlight:
      '选「四机共同网格」可在同一组 29 个波长上比较相机的拟合残差。切换到各机原表网格，观察波段和间隔对拟合的影响。点数表示参与拟合的表格行数，仪器实际测量次数须查测量记录。',
    provenance: {
      method: '独立数值对照',
      verification:
        '用 NumPy 对 Sigma SD Merrill 原始 NPL 表做最小二乘拟合，合计相对残差约 36.14%。四机对照另核对共同波长是否一致。',
      data: 'ARRI D21（scitech，2017）、Sony α7S III（Weta Digital physlight，2025）：AMPAS rawtoaces-data，Apache-2.0；Nikon 5100、Sigma SD Merrill：NPL（Colour Science 0.4.4）',
      domain:
        '按所选网格逐波长等权拟合 CIE 1931 2°。各通道残差为误差向量范数除以目标向量范数，合计使用三个通道的全部分量。',
      approximation:
        '实际相机矩阵通常还按训练色样与光源优化。Sigma 原表仅覆盖 400–680 nm。Sony 表中 730–780 nm 的 11 行数据相同，按原表保留。各型号的结果仅适用于所列数据。',
      reference: 'Luther 1927；Ives 1915',
      links: [
        {
          label: 'NPL · Nikon 与 Sigma 原表',
          href: 'https://github.com/colour-science/colour/blob/v0.4.4/colour/characterisation/datasets/cameras/dslr/sensitivities.py',
        },
        {
          label: 'rawtoaces · ARRI 与 Sony 原表',
          href: 'https://github.com/AcademySoftwareFoundation/rawtoaces-data/tree/e9b8503cf8a0641f40e5345d9757bde60c15f423/data/camera',
        },
      ],
    },
    mount: cameraFigure,
  },
];
export const groups: FigureGroup[] = [{ figures }];
