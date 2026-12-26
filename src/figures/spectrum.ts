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
  CAMERAS,
  D65_SPD,
  emissionToXYZ,
  metamericPair,
  reflectanceToXYZ,
  RGB_CMF,
  spectralLocus,
  WAVELENGTHS,
  xyToUvPrime,
} from '../science/spectral';
import type { FigureContext, FigureDef, FigureGroup } from './page';
import {
  axes,
  axisProbe,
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
  readoutTable,
  segmented,
  select,
  SERIES,
  step,
  stepNote,
  ticks,
  type Frame,
} from './plot';

import { blackbody } from './blackbody';
import {
  LAMBDA,
  twoDegree,
  tenDegree,
  series,
  spectrumBand,
  spectralPad,
  cursor,
  dot,
} from './spectral-plot';

// The historical CIE RGB table is only available on a 5 nm grid.
const rgbCmfAt = (values: number[], lambda: number) => {
  const p = (lambda - LAMBDA[0]) / 5;
  const i = Math.min(Math.floor(p), values.length - 2);
  return values[i] + (values[i + 1] - values[i]) * (p - i);
};
const observerCredit = 'CIE 2019 · 10.25039/CIE.DS.xvudnb9b · CC BY-SA 4.0';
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
  return ({ host, controls, readout, measure, provideCsv }: FigureContext) => {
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
    provideCsv(
      '导出 380–780 nm 逐纳米配色函数，标记历史 RGB 插值点',
      () =>
        twoDegree.map((xyz, i) => {
          const nm = i + LAMBDA[0];
          const xy = xyzToXy(xyz);
          const uv = xyToUvPrime(xy);
          const xy10 = showTen ? xyzToXy(tenDegree[i]) : null;
          return {
            wavelength_nm: nm,
            selected: nm === lambda,
            observer_2deg: observerCredit,
            x_bar_2deg: xyz[0],
            y_bar_2deg: xyz[1],
            z_bar_2deg: xyz[2],
            x_2deg: xy[0],
            y_2deg: xy[1],
            u_prime_2deg: uv[0],
            v_prime_2deg: uv[1],
            ...(xy10 && {
              x_bar_10deg: ten[0][i],
              y_bar_10deg: ten[1][i],
              z_bar_10deg: ten[2][i],
              x_10deg: xy10[0],
              y_10deg: xy10[1],
            }),
            ...(kind === 'rgb' && {
              r_bar: rgbCmfAt(RGB_CMF.r, nm),
              g_bar: rgbCmfAt(RGB_CMF.g, nm),
              b_bar: rgbCmfAt(RGB_CMF.b, nm),
              rgb_interpolated: nm % 5 !== 0,
            }),
          };
        }),
      () => play.pause(),
    );
    let lastFrame: Frame | undefined;
    const info = el('div', { class: 'readout-list' });
    readout.append(info);
    const plot = createCanvas(
      host,
      (ctx, width, height) => {
        const f = frame(width, height, LAMBDA, range, spectralPad);
        if (ctx.canvas === plot.canvas) lastFrame = f;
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
      probe.set(lambda, 1, ...LAMBDA, `${lambda} nm`);
      const values = curves.map((c) => curveValue(c.values));
      const xyz = twoDegree[lambda - LAMBDA[0]];
      const [x, y] = xyzToXy(xyz);
      const uv = xyToUvPrime([x, y]);
      const tenValues = tenDegree[lambda - LAMBDA[0]];
      const [x10, y10] = xyzToXy(tenValues);
      const interpolated = kind === 'rgb' && lambda % 5 !== 0;
      measure(
        [interpolated ? 'λ · RGB 插值' : '波长 λ', lambda + ' nm'],
        ...curves.map((c, i): [string, string] => [
          c.name + (showTen ? ' · 2° / 10°' : ' · 2°'),
          formatReadout(values[i], 5) +
            (showTen ? ' / ' + tenValues[i].toFixed(5) : ''),
        ]),
      );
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
    const probe = axisProbe(
      plot.canvas,
      () => lastFrame,
      (nm) => {
        play.pause();
        play.set(nm);
      },
    );
    update();
    return () => {
      probe.destroy();
      play.destroy();
      plot.destroy();
    };
  };
}

// ------------------------------------------------------- additive light mixture
function lightMixture({ host, controls, readout, measure }: FigureContext) {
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
      measure(
        [pair.lamps[1] + ' 占比', share + '%'],
        ['混合光 x', stimuli[1].xy[0].toFixed(4)],
        ['混合光 y', stimuli[1].xy[1].toFixed(4)],
        ['相对 Y', stimuli[1].Y.toFixed(2)],
      );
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
function metamerism({ host, controls, readout, measure }: FigureContext) {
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
    const deltaText = delta.toFixed(delta < 0.01 ? 4 : 2);
    measure(
      ['光源', lightName],
      ['样本 1 · 适配 Y', a[1].toFixed(4), css(displayRgb(a).rgb)],
      ['样本 2 · 适配 Y', b[1].toFixed(4), css(displayRgb(b).rgb)],
      ['适配后 ΔE₀₀', deltaText],
    );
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
      el('span', {}, `ΔE2000 = ${deltaText}（适配后，CIELAB D50）`),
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
function tm30Figure({ host, controls, readout, measure }: FigureContext) {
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
    measure(
      ['光源', source.name],
      ['Rf', source.rf.toFixed(0)],
      ['Rg', source.rg.toFixed(0)],
      view === 'vector'
        ? ['Rcs · h' + (bin + 1), pct(rcs[bin])]
        : ['CCT', Math.round(source.cct) + ' K'],
    );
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
  // Both views of a camera use its full native peak. Only the wavelengths
  // in the fit are shown as measured points or offered for inspection.
  const peak = Math.max(...camera.r, ...camera.g, ...camera.b);
  const fitted = samples.map(({ nm, sensor, observer: target }) => {
    const value = multiply(M, sensor);
    const residual = value.map((v, axis) => v - target[axis]) as Vec3;
    residual.forEach((delta, axis) => {
      error += delta ** 2;
      total += target[axis] ** 2;
      channelError[axis] += delta ** 2;
      channelTotal[axis] += target[axis] ** 2;
    });
    return {
      nm,
      sensor,
      normalized: sensor.map((v) => v / peak),
      observer: target,
      value,
      residual,
    };
  });
  return {
    matrix: M,
    peak,
    fitted,
    residual: Math.sqrt(error / total),
    channels: channelError.map((e, i) => Math.sqrt(e / channelTotal[i])),
  };
}
function cameraFigure({
  host,
  controls,
  readout,
  measure,
  provideCsv,
}: FigureContext) {
  // Preserve Colour's dataset keys and show the camera model with its usual spelling.
  const choices = Object.keys(CAMERAS).map((id) => ({
    id,
    name: id.replace('SDMerill', 'SD Merrill').replace(/ \(.+\)$/, ''),
  }));
  let choice = choices[0];
  let commonGrid = false;
  let fit: ReturnType<typeof fitCameraSensitivity>;
  let lastFrame: Frame | undefined;
  let nm = 550;
  provideCsv('导出当前拟合网格的相机灵敏度、标准观察者、估计值与残差', () =>
    fit.fitted.map((p) => ({
      camera: choice.id,
      grid: commonGrid ? 'common' : 'native',
      wavelength_nm: p.nm,
      selected: p.nm === nm,
      sensor_R: p.sensor[0],
      sensor_G: p.sensor[1],
      sensor_B: p.sensor[2],
      plotted_R: p.normalized[0],
      plotted_G: p.normalized[1],
      plotted_B: p.normalized[2],
      observer_2deg: observerCredit,
      x_bar: p.observer[0],
      y_bar: p.observer[1],
      z_bar: p.observer[2],
      fit_X: p.value[0],
      fit_Y: p.value[1],
      fit_Z: p.value[2],
      residual_X: p.residual[0],
      residual_Y: p.residual[1],
      residual_Z: p.residual[2],
      relative_rms: fit.residual,
      relative_rms_X: fit.channels[0],
      relative_rms_Y: fit.channels[1],
      relative_rms_Z: fit.channels[2],
      ...Object.fromEntries(
        fit.matrix.flatMap((row, i) =>
          row.map((v, j) => [`matrix_${'XYZ'[i]}_${'RGB'[j]}`, v]),
        ),
      ),
    })),
  );
  const info = el('div', { class: 'readout-list' });
  const local = el('div', { class: 'readout-list camera-residual' });
  const coefficients = el('div');
  readout.append(
    info,
    local,
    el(
      'details',
      { class: 'source-details camera-matrix' },
      el('summary', {}, '最小二乘拟合矩阵'),
      coefficients,
      el(
        'p',
        { class: 'inspector-hint' },
        '每一行乘以同一波长的原表 RGB 列向量，得到一项配色函数估计值。上图为便于显示单独按峰值归一，矩阵使用原表数值。',
      ),
    ),
  );
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const half = (height - 10) / 2;
      const top = frame(width, half, LAMBDA, [0, 1.05], {
        ...spectralPad,
        bottom: 30,
      });
      if (ctx.canvas === plot.canvas) lastFrame = top;
      axes(ctx, top, {
        xTicks: ticks(400, 780, 50),
        yTicks: ticks(0, 1, 0.5),
        yLabel: '相机灵敏度（归一）',
        yFormat: (v) => v.toFixed(1),
      });
      for (const i of [0, 1, 2]) {
        const samples = fit.fitted.map((p): [number, number] => [
          p.nm,
          p.normalized[i],
        ]);
        polyline(ctx, top, samples, SERIES[i], 1.4);
        for (const [nm, value] of samples)
          dot(ctx, top.sx(nm), top.sy(value), SERIES[i], 1.6);
      }
      cursor(ctx, top, nm);
      label(ctx, choice.name, top.left, 11, INK.bright, 'left', 12);
      label(ctx, `${nm} nm`, top.left + top.width, 11, INK.bright, 'right', 12);
      ctx.save();
      ctx.translate(0, half + 10);
      const all = [...twoDegree.flat(), ...fit.fitted.flatMap((p) => p.value)];
      const bottom = frame(
        width,
        half,
        LAMBDA,
        [Math.min(0, ...all) - 0.05, Math.max(...all) * 1.08],
        spectralPad,
      );
      axes(ctx, bottom, {
        xTicks: ticks(400, 780, 50),
        yTicks: ticks(bottom.y[0], bottom.y[1], 0.5),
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
      cursor(ctx, bottom, nm);
      label(
        ctx,
        '— CIE 1931 2°      ┄ 3×3 拟合',
        bottom.left,
        10,
        INK.text,
        'left',
        11,
      );
      ctx.restore();
      plot.canvas.dataset.camera = choice.id;
      plot.canvas.dataset.lambda = String(nm);
    },
    '相机光谱灵敏度与人眼配色函数',
  );
  const probe = axisProbe(plot.canvas, () => lastFrame, showSample);
  function showSample(wavelength: number) {
    // Switching cameras can change both the step and the covered range.
    // Snap once to an actual fitted row, including the two endpoints.
    const points = fit.fitted;
    const start = points[0].nm;
    const spacing = points[1].nm - start;
    const i = Math.round((wavelength - start) / spacing);
    const p = points[Math.min(points.length - 1, Math.max(0, i))];
    nm = p.nm;
    measure(
      ['相机', choice.name],
      ['波长 λ', nm + ' nm'],
      ['拟合点', String(fit.fitted.length)],
      ['相对 RMS 残差', (fit.residual * 100).toFixed(1) + '%'],
    );
    probe.set(nm, spacing, start, points[points.length - 1].nm, `${nm} nm`);
    local.replaceChildren(
      el('strong', {}, `${nm} nm · 拟合残差`),
      readoutTable(
        ['', 'CIE 2°', '拟合', '拟合 − CIE'],
        ['x̄', 'ȳ', 'z̄'].map((name, axis) => [
          name,
          formatReadout(p.observer[axis]),
          formatReadout(p.value[axis]),
          formatReadout(p.residual[axis], 4, true),
        ]),
        10,
      ),
      el(
        'p',
        { class: 'step-note' },
        `原表 RGB　${p.sensor.map((v) => formatReadout(v, 5)).join(' / ')}`,
      ),
    );
    if (fit.peak !== 1)
      local.append(
        el(
          'p',
          { class: 'step-note' },
          `图上 RGB　${p.normalized.map((v) => formatReadout(v, 5)).join(' / ')}`,
        ),
      );
    plot.redraw();
  }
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
    coefficients.replaceChildren(
      readoutTable(
        ['', 'R', 'G', 'B'],
        fit.matrix.map((row, i) => [
          ['x̄', 'ȳ', 'z̄'][i],
          ...row.map((v) => formatReadout(v, 5)),
        ]),
      ),
    );
    showSample(nm);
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
    step(
      '取样',
      stepNote('沿横轴取样，方向键逐点移动', '轻点或横拖曲线选取波长'),
    ),
  );
  update();
  return () => {
    probe.destroy();
    plot.destroy();
  };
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
        '逐行核对 2° 观察者 360–830 nm 的 471 行，绘图与 CSV 使用其中 380–780 nm 的 401 行。另核对 418、442、498、517 nm 的两个视场读数。',
      data: 'CIE 1931 2° 取自 CIE 2019 原表（DOI 10.25039/CIE.DS.xvudnb9b，CC BY-SA 4.0），CIE 1964 10° 取自 Colour Science 0.4.4。',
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
    conditions:
      'CIE 1931 2° · 380–780 nm / 5 nm · S(560 nm) = 1 · 2000–10000 K',
    reading:
      '实线为黑体光谱，虚线为对照光谱。沿横轴取样可比较同一波长的相对值，底色仅标示波长。',
    grade: 'reference',
    highlight:
      '选择 6504 K，比较黑体和 D65 在蓝端的光谱与 Duv。相关色温接近时，光谱仍可能差异明显。也可固定当前黑体，分别从 3000 K 和 8000 K 升温 1000 K，比较两次的色度距离 Δu′v′。高色温端的位移更小。倒色温 mired = 10⁶/T。',
    provenance: {
      method: '独立数值对照',
      verification:
        '用 Colour Science 0.4.4 核对普朗克轨迹，xy 各分量容差 10⁻⁹。另对照六个温度的 610 nm 相对值、至 D65 的色度距离，以及独立数值寻优得到的光谱峰值。',
      data: '普朗克公式与 Colour Science 0.4.4 的 CIE D65 光谱。对照白点取 BT.709 标称 xy (0.3127, 0.3290)，独立于截取的光谱窗口。',
      domain:
        '曲线按波长每 5 nm 取样，统一除以 560 nm 处的值。黑体色度按 360–830 nm、1 nm 的 CIE 1931 2° 观察者积分。CCT 和有符号 Duv 用 CIE 1960 uv。局部图箭头由当前黑体指向对照白点，虚线通过该对照色温在普朗克轨迹上的垂足。Δu′v′ 为两点在 CIE 1976 色度图中的欧氏距离，不含亮度。',
      approximation: `纵轴随两条曲线调整，叠加六档时固定为 0–8。色样和光谱底色在 ${displayName} 中裁剪负线性通道，最大通道归一为 1。曲线高度表示相对光谱分布，不能据此比较灯具亮度。`,
      reference:
        'CIE 015:2018，c₂ = 1.4388×10⁻² m·K。波长域峰值 λmax = c₂ / (4.965114… × T)。',
      links: [
        {
          label: 'CIE 标准光源 D65',
          href: 'https://cie.co.at/datatable/cie-standard-illuminant-d65',
        },
        {
          label: 'NIST · CCT 与 Duv',
          href: 'https://www.nist.gov/publications/practical-use-and-calculation-cct-and-duv',
        },
        {
          label: 'ITU-R BT.709 · 基色与白点',
          href: 'https://www.itu.int/rec/R-REC-BT.709/en',
        },
      ],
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
      data: 'CIE 1931 2° 配色函数取自 CIE 2019 原表，A 与 D65 光谱取自 Colour Science 0.4.4。',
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
      '上图仅显示参与拟合的相机采样点，按原表峰值归一。下图实线为 CIE 配色函数，虚线为同一网格的 3×3 矩阵拟合值。',
    grade: 'reference',
    highlight:
      '选「四机共同网格」可在同一组 29 个波长上比较相机的拟合残差。切换到各机原表网格，观察波段和间隔对拟合的影响。点数表示参与拟合的表格行数，仪器实际测量次数须查测量记录。',
    provenance: {
      method: '独立数值对照',
      verification:
        '用 NumPy 独立核对四台相机、两种网格的矩阵系数、550 nm 拟合值和合计相对残差，绝对容差 10⁻⁹。Sigma SD Merrill 原表的合计相对残差约 36.14%。',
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
