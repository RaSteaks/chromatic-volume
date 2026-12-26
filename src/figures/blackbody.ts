import { displayName } from '../display';
import { button, el, toggle } from '../dom';
import { locus, visibleBoundary, type XY } from '../science/chromaticity';
import { D65_XY, xyToXYZ } from '../science/linear';
import {
  blackbodyPeakNm,
  blackbodySpd,
  blackbodyXy,
  cctDuv,
  chromaticityDistance,
  D65_SPD,
  planckianLocus,
  isotherm,
  xyToUv,
  WAVELENGTHS,
  xyToUvPrime,
} from '../science/spectral';
import { drawFill } from './chromaticity-fill';
import type { FigureContext } from './page';
import {
  axes,
  axisProbe,
  chromaticityColor,
  createCanvas,
  css,
  formatReadout,
  frame,
  INK,
  label,
  playback,
  polyline,
  readoutTable,
  step,
  ticks,
  type Frame,
} from './plot';
import {
  cursor,
  dot,
  LAMBDA,
  series,
  spectralPad,
  spectrumBand,
  wavelengthGradient,
} from './spectral-plot';

const referenceTemperatures = [2000, 3000, 4000, 5500, 6500, 10000];
const normalizationIndex = WAVELENGTHS.indexOf(560);
/** All available white points are D65 or actual Planckian radiators in
 * the supported CCT interval. Retain their unrounded values when pinned. */
function whiteReading(xy: XY) {
  return { xy, uv: xyToUvPrime(xy), uv1960: xyToUv(xy), ...cctDuv(xy)! };
}
const daylight = {
  name: 'D65',
  // Nominal D65 white is not the result of integrating the cropped 5 nm curve.
  ...whiteReading(D65_XY),
  spd: D65_SPD.map((v) => v / D65_SPD[normalizationIndex]),
};
function radiator(k: number) {
  return {
    name: `${k} K`,
    ...whiteReading(blackbodyXy(k)),
    spd: blackbodySpd(k),
    peakNm: blackbodyPeakNm(k),
    mired: 1e6 / k,
  };
}
const temperatureColor = (xy: XY) => css(chromaticityColor(xyToXYZ(xy)));

/** A separate, equal-unit xy plot keeps the Planckian locus off the SPD axes. */
function whitePointPlot(host: HTMLElement, points: () => [XY, XY]) {
  const path = planckianLocus();
  return createCanvas(
    host,
    (ctx, width, height) => {
      const f = frame(
        width,
        height,
        [0, 0.8],
        [0, 0.9],
        { left: 28, right: 8, top: 8, bottom: 25 },
        true,
      );
      drawFill(ctx, f, visibleBoundary, (p) => p, 'xy', 0.76);
      axes(ctx, f, {
        xTicks: ticks(0, 0.8, 0.2),
        yTicks: ticks(0, 0.8, 0.2),
        xFormat: (v) => v.toFixed(1),
        yFormat: (v) => v.toFixed(1),
      });
      polyline(ctx, f, [...locus, locus[0]], '#ffffffa0', 1);
      polyline(ctx, f, path, INK.canvas, 3);
      polyline(ctx, f, path, INK.bright, 1);
      label(ctx, 'y', f.left - 14, f.top - 1);
      label(ctx, 'x', f.left + f.width + 11, f.top + f.height);
      const [current, reference] = points();
      const x = f.sx(reference[0]);
      const y = f.sy(reference[1]);
      // A square remains visible around the disc at coincident white points.
      ctx.strokeStyle = INK.canvas;
      ctx.lineWidth = 3;
      ctx.strokeRect(x - 7, y - 7, 14, 14);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 7, y - 7, 14, 14);
      dot(
        ctx,
        f.sx(current[0]),
        f.sy(current[1]),
        temperatureColor(current),
        4.5,
      );
    },
    'CIE 1931 xy 普朗克轨迹，圆点为当前黑体，方框为对照白点',
  );
}

/** Duv is perpendicular to the Planckian locus in CIE 1960 uv. The
 * separate 1976 distance in the table must never set these vector lengths. */
function whiteDetailPlot(host: HTMLElement, points: () => [XY, XY, number]) {
  const path = planckianLocus().map(xyToUv);
  return createCanvas(
    host,
    (ctx, width, height) => {
      const [xy, compare, cct] = points();
      const a = xyToUv(xy),
        b = xyToUv(compare);
      const foot = xyToUv(blackbodyXy(cct));
      const pad = { left: 64, right: 24, top: 12, bottom: 42 };
      const availableX = width - pad.left - pad.right;
      const availableY = height - pad.top - pad.bottom;
      if (availableX <= 0 || availableY <= 0) return;
      // One scale in both directions. The minimum extent stabilizes coincident
      // points and keeps a D65 / 6504 K comparison legible at phone sizes.
      const centreU = (a[0] + b[0]) / 2,
        centreV = (a[1] + b[1]) / 2;
      const unit =
        Math.max(
          Math.abs(a[0] - b[0]) / availableX,
          Math.abs(a[1] - b[1]) / availableY,
          0.004 / Math.min(availableX, availableY),
        ) * 1.65;
      const range = (mid: number, pixels: number): XY => [
        mid - (pixels * unit) / 2,
        mid + (pixels * unit) / 2,
      ];
      const f = frame(
        width,
        height,
        range(centreU, availableX),
        range(centreV, availableY),
        pad,
        true,
      );
      const spacing = unit * 24;
      const scale = 10 ** Math.floor(Math.log10(spacing));
      const dy = [1, 2, 5, 10].find((k) => k * scale >= spacing)! * scale;
      // Tying horizontal labels to whole vertical steps keeps two or
      // more legible u ticks even when the white points nearly coincide.
      const dx = Math.ceil((46 * unit) / dy) * dy;
      const format = (v: number) =>
        v.toFixed(Math.max(2, -Math.floor(Math.log10(dy))));
      axes(ctx, f, {
        xTicks: ticks(...f.x, dx),
        yTicks: ticks(...f.y, dy),
        xFormat: format,
        yFormat: format,
        xLabel: 'u',
        yLabel: 'v',
      });
      // Include the analytic foot and the current blackbody as vertices.
      const segment = [...path, foot, a].sort((p, q) => p[0] - q[0]);
      polyline(ctx, f, segment, '#c5c5c5', 1.7);
      polyline(ctx, f, isotherm(cct, 0.05).map(xyToUv), '#95d2fa', 1.3, [4, 3]);
      const ax = f.sx(a[0]),
        ay = f.sy(a[1]),
        bx = f.sx(b[0]),
        by = f.sy(b[1]);
      const length = Math.hypot(ax - bx, ay - by);
      if (length > 18) {
        const angle = Math.atan2(by - ay, bx - ax);
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(angle);
        ctx.strokeStyle = '#f0b35e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(5, 0);
        ctx.lineTo(length - 8, 0);
        ctx.moveTo(length - 14, -4);
        ctx.lineTo(length - 8, 0);
        ctx.lineTo(length - 14, 4);
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = '#f0b35e';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx - 6, by - 6, 12, 12);
      dot(ctx, ax, ay, temperatureColor(xy), 4);
    },
    '白点局部图，CIE 1960 uv，等比例坐标。圆点到方框为黑体至对照的色度位移，虚线为对照白点的等色温线。',
  );
}

function spectralArea(ctx: CanvasRenderingContext2D, f: Frame, spd: number[]) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(f.left, f.sy(0));
  spd.forEach((value, i) => ctx.lineTo(f.sx(WAVELENGTHS[i]), f.sy(value)));
  ctx.lineTo(f.sx(780), f.sy(0));
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = wavelengthGradient(ctx, f);
  ctx.globalAlpha = 0.45;
  ctx.fillRect(f.left, f.top, f.width, f.height);
  // The contour alone encodes power. Fade the wavelength key towards zero so
  // its colours cannot be mistaken for the integrated appearance of the lamp.
  ctx.globalAlpha = 1;
  const fade = ctx.createLinearGradient(0, f.top, 0, f.sy(0));
  fade.addColorStop(0, INK.canvas + '00');
  fade.addColorStop(0.6, INK.canvas + '54');
  fade.addColorStop(1, INK.canvas + 'ed');
  ctx.fillStyle = fade;
  ctx.fillRect(f.left, f.top, f.width, f.height);
  ctx.restore();
}

export function blackbody({
  host,
  controls,
  readout,
  measure,
  describePlate,
  provideCsv,
}: FigureContext) {
  let temperature = 3000;
  let current = radiator(temperature);
  let reference = daylight;
  let distance = chromaticityDistance(current.xy, reference.xy);
  let sample = WAVELENGTHS.indexOf(610);
  let overview = false;
  const curves = referenceTemperatures.map((k) => series(blackbodySpd(k)));
  provideCsv(
    '导出 5 nm 光谱、对照值和两组 CIE 1931 色度坐标',
    () =>
      WAVELENGTHS.map((nm, i) => ({
        wavelength_nm: nm,
        selected: i === sample,
        normalization_nm: 560,
        temperature_K: temperature,
        mired: current.mired,
        peak_nm: current.peakNm,
        blackbody_relative: current.spd[i],
        blackbody_x_1931: current.xy[0],
        blackbody_y_1931: current.xy[1],
        blackbody_u_prime: current.uv[0],
        blackbody_v_prime: current.uv[1],
        blackbody_cct_K: current.cct,
        blackbody_duv: current.duv,
        reference: reference.name,
        reference_relative: reference.spd[i],
        reference_x_1931: reference.xy[0],
        reference_y_1931: reference.xy[1],
        reference_u_prime: reference.uv[0],
        reference_v_prime: reference.uv[1],
        reference_cct_K: reference.cct,
        reference_duv: reference.duv,
        blackbody_u_1960: current.uv1960[0],
        blackbody_v_1960: current.uv1960[1],
        reference_u_1960: reference.uv1960[0],
        reference_v_1960: reference.uv1960[1],
        delta_uv_prime: distance,
        ...(overview &&
          Object.fromEntries(
            curves.map((curve, j) => [
              `reference_${referenceTemperatures[j]}K`,
              curve[i][1],
            ]),
          )),
      })),
    () => play.pause(),
  );
  const chartHead = el('div', { class: 'spectrum-legend' });
  const sampleLabel = el('strong', { class: 'mono wavelength-value' });
  const currentValue = el('span', { class: 'mono' });
  const referenceValue = el('span', { class: 'mono' });
  const currentName = el('span');
  const referenceName = el('span');
  chartHead.append(
    sampleLabel,
    el('span', { class: 'spectrum-key' }, currentName, currentValue),
    el(
      'span',
      { class: 'spectrum-key reference-key' },
      referenceName,
      referenceValue,
    ),
  );
  host.append(chartHead);

  const swatch = el('i');
  const kelvin = el('strong');
  const peak = el('span');
  const info = el('div', { class: 'readout-list white-coordinates' });
  const xyHost = el('div', { class: 'white-plot' });
  const uvHost = el('div', { class: 'white-zoom' });
  const vectorLegend = el('span');
  const detail = el(
    'section',
    { class: 'white-detail' },
    el(
      'div',
      { class: 'scope-title' },
      'CIE 1960 uv',
      el('span', {}, '白点局部 · 等比例'),
    ),
    uvHost,
    el(
      'div',
      { class: 'white-vector' },
      vectorLegend,
      el('span', {}, '┄ Duv 法线'),
      el('span', {}, '— 普朗克轨迹'),
    ),
  );
  readout.append(
    el(
      'div',
      { class: 'temperature-reading' },
      swatch,
      el('div', {}, kelvin, peak),
    ),
    el(
      'div',
      { class: 'white-comparison' },
      el(
        'section',
        { class: 'white-overview' },
        el(
          'div',
          { class: 'scope-title' },
          'CIE 1931 xy',
          el('span', {}, '普朗克轨迹'),
        ),
        xyHost,
      ),
      info,
      detail,
    ),
  );
  const xyPlot = whitePointPlot(xyHost, () => [current.xy, reference.xy]);
  const zoomPlot = whiteDetailPlot(uvHost, () => [
    current.xy,
    reference.xy,
    reference.cct,
  ]);

  describePlate(() => ({
    inset: zoomPlot.canvas,
    legend: [
      {
        text: `— 黑体 ${current.name}   S(${WAVELENGTHS[sample]} nm) ${current.spd[sample].toFixed(4)}`,
        color: temperatureColor(current.xy),
      },
      {
        text: `┄ ${reference.name}   ${reference.spd[sample].toFixed(4)}`,
        color: '#d3e9ff',
      },
      {
        text: `○ 黑体 → □ ${reference.name}   ·   ┄ Duv 法线`,
        color: '#ffdb90',
      },
    ],
    notes:
      '局部图按 CIE 1960 uv 等比例绘制。Δu′v′ 在 CIE 1976 u′v′ 平面计算。' +
      (overview
        ? '叠加 ' + referenceTemperatures.join('、') + ' K 黑体。'
        : ''),
  }));
  let lastFrame: Frame | undefined;
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      // The overview always includes the whole 2000 K red tail. In detail
      // mode keep the same 0–2.5 scale until a hotter or cooler trace needs more room.
      const max = Math.max(...current.spd, ...reference.spd);
      const upper = overview ? 8 : Math.max(2.5, Math.ceil(max * 2.1) / 2);
      const f = frame(width, height, LAMBDA, [0, upper], {
        ...spectralPad,
        top: ctx.canvas === plot.canvas ? chartHead.offsetHeight + 16 : 22,
        bottom: 62,
      });
      if (ctx.canvas === plot.canvas) lastFrame = f;
      spectralArea(ctx, f, current.spd);
      axes(ctx, f, {
        xTicks: ticks(400, 780, 50),
        yTicks: ticks(0, upper, upper <= 4 ? 0.5 : 1),
        yFormat: (v) => v.toFixed(1),
        xLabel: '波长 λ / nm',
        xLabelOffset: 52,
        yLabel: '相对光谱分布 S(λ)',
      });
      spectrumBand(ctx, f);
      if (overview) {
        curves.forEach((curve, i) => {
          polyline(ctx, f, curve, '#ffffff60', 1.2);
          const left = i >= 3;
          const [lambda, value] = curve[left ? 0 : curve.length - 1];
          // The 5500 K and 6500 K spectra pass very close together at the
          // blue edge. Exact cursor readings are listed below the diagram.
          if (i < 2 || i === curves.length - 1)
            label(
              ctx,
              `${referenceTemperatures[i]} K`,
              f.sx(lambda) + (left ? 5 : -5),
              f.sy(value) - 11,
              INK.text,
              left ? 'left' : 'right',
            );
        });
      }
      const color = temperatureColor(current.xy);
      polyline(ctx, f, series(current.spd), INK.canvas, 4.5);
      polyline(ctx, f, series(current.spd), color, 2.7);
      polyline(ctx, f, series(reference.spd), '#d3e9ff', 1.8, [6, 4]);
      const lambda = WAVELENGTHS[sample];
      const x = f.sx(lambda);
      cursor(ctx, f, lambda);
      dot(ctx, x, f.sy(reference.spd[sample]), '#d3e9ff', 4);
      dot(ctx, x, f.sy(current.spd[sample]), color, 5.5);
      plot.canvas.dataset.temperature = String(temperature);
      plot.canvas.dataset.lambda = String(lambda);
    },
    '黑体辐射光谱，左右方向键每次移动 5 nm',
  );

  const overviewValues = el('div', { class: 'reference-values', hidden: true });
  const referenceButtons = referenceTemperatures.map((k) => {
    const choice = button(
      `${k} K`,
      () => {
        play.pause();
        play.set(k);
      },
      { class: 'reference-choice' },
    );
    choice.setAttribute('aria-label', `${k} K`);
    const value = el('code');
    choice.append(value);
    overviewValues.append(choice);
    return { choice, value };
  });
  host.after(overviewValues);
  function updateProbe() {
    const lambda = WAVELENGTHS[sample];
    sampleLabel.textContent = `${lambda} nm`;
    currentValue.textContent = current.spd[sample].toFixed(4);
    referenceValue.textContent = reference.spd[sample].toFixed(4);
    measure(
      ['黑体', current.name, temperatureColor(current.xy)],
      [`S(${lambda} nm)`, currentValue.textContent],
      [reference.name + ' · Duv', formatReadout(reference.duv, 5, true)],
      ['Δu′v′', distance.toFixed(5)],
    );
    probe.set(
      lambda,
      5,
      ...LAMBDA,
      `${lambda} nm，黑体 ${currentValue.textContent}，${reference.name} 对照 ${referenceValue.textContent}`,
    );
    overviewValues.hidden = !overview;
    if (overview)
      referenceButtons.forEach(({ choice, value }, i) => {
        const reading = curves[i][sample][1].toFixed(4);
        value.textContent = reading;
        choice.setAttribute(
          'aria-description',
          `${lambda} nm 相对值 ${reading}`,
        );
        choice.setAttribute(
          'aria-pressed',
          String(temperature === referenceTemperatures[i]),
        );
      });
    plot.redraw();
  }

  function update() {
    const color = temperatureColor(current.xy);
    swatch.style.backgroundColor = color;
    swatch.title = `${displayName} 色度示意，裁剪负通道后最大线性通道归一为 1`;
    kelvin.textContent = current.name;
    const maximum = current.peakNm;
    const outside = maximum < LAMBDA[0] || maximum > LAMBDA[1];
    peak.textContent = `λmax ${maximum.toFixed(1)} nm${outside ? '（图外）' : ''}`;
    currentName.textContent = `黑体 ${current.name}`;
    chartHead.style.setProperty('--radiator', color);
    referenceName.textContent = reference.name;
    distance = chromaticityDistance(current.xy, reference.xy);
    info.replaceChildren(
      readoutTable(
        ['色度', '● 黑体', '□ ' + reference.name],
        [
          ['x', current.xy[0].toFixed(5), reference.xy[0].toFixed(5)],
          ['y', current.xy[1].toFixed(5), reference.xy[1].toFixed(5)],
          ['u′', current.uv[0].toFixed(5), reference.uv[0].toFixed(5)],
          ['v′', current.uv[1].toFixed(5), reference.uv[1].toFixed(5)],
          ['CCT / K', current.cct.toFixed(0), reference.cct.toFixed(0)],
          [
            'Duv',
            formatReadout(current.duv, 5, true),
            formatReadout(reference.duv, 5, true),
          ],
        ],
        9,
      ),
      el(
        'div',
        { class: 'chroma-distance' },
        'Δu′v′',
        el('code', {}, distance.toFixed(5)),
      ),
      el(
        'p',
        { class: 'step-note' },
        `倒色温 ${current.mired.toFixed(1)} mired · 色样为 ${displayName} 近似`,
      ),
    );
    detail.toggleAttribute('data-near', distance < 0.02);
    vectorLegend.textContent = `○ 黑体 → □ ${reference.name}`;
    zoomPlot.redraw();
    xyPlot.redraw();
    updateProbe();
  }

  const play = playback({
    id: 'temperature',
    label: '色温',
    min: 2000,
    max: 10000,
    step: 1,
    value: temperature,
    speed: 1600,
    bounce: true,
    format: (v) => `${v} K`,
    onChange: (v) => {
      temperature = v;
      current = radiator(v);
      update();
      for (const b of presets)
        b.setAttribute('aria-pressed', String(Number(b.dataset.kelvin) === v));
    },
  });
  const presets = [3200, 5600, 6504].map((k) => {
    const item = button(
      `${k} K`,
      () => {
        play.pause();
        play.set(k);
      },
      { class: 'segment' },
    );
    item.dataset.kelvin = String(k);
    item.setAttribute('aria-pressed', 'false');
    return item;
  });
  const pin = button('固定当前黑体', () => {
    play.pause();
    reference = current;
    reset.disabled = false;
    update();
  });
  const reset = button(
    '恢复 D65',
    () => {
      reference = daylight;
      reset.disabled = true;
      update();
    },
    { class: 'button subtle' },
  );
  reset.disabled = true;
  controls.append(
    step('', play.element),
    step('常用色温', el('div', { class: 'segmented' }, ...presets)),
    step('对照', pin, reset),
    step(
      '',
      toggle('blackbody-overview', '叠加六档黑体 · 固定纵轴', false, (on) => {
        overview = on;
        updateProbe();
      }),
    ),
  );

  const probe = axisProbe(
    plot.canvas,
    () => lastFrame,
    (nm) => {
      const next = WAVELENGTHS.indexOf(nm);
      if (next === sample) return;
      sample = next;
      updateProbe();
    },
  );
  update();
  return () => {
    probe.destroy();
    overviewValues.remove();
    play.destroy();
    plot.destroy();
    xyPlot.destroy();
    zoomPlot.destroy();
  };
}
