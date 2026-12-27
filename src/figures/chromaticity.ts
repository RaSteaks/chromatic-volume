import { displayName } from '../display';
import Color from 'colorjs.io';
import gamutData from '../data/gamuts.json' with { type: 'json' };
import { el, toggle } from '../dom';
import type { Vec3 } from '../model';
import { D65_XY, xyToXYZ, xyzToXy } from '../science/linear';
import {
  area,
  classifyChromaticity,
  compareGamuts,
  locus,
  visibleBoundary,
  visibleRegion,
  type XY,
} from '../science/chromaticity';
import { drawFill } from './chromaticity-fill';
import {
  blackbodyXy,
  cctDuv,
  chromaticityDistance,
  daylightXy,
  isotherm,
  OBSERVER_1964,
  planckianLocus,
  uvPrimeToXy,
  xyToUvPrime,
} from '../science/spectral';
import '../spaces';
import type { FigureContext, FigureDef, FigureGroup } from './page';
import { whiteAdaptation } from './white-adaptation';
import {
  axes,
  chartFont,
  chromaticityColor,
  createCanvas,
  crosshair,
  css,
  displayRgb,
  formatReadout,
  frame,
  INK,
  label,
  labelFont,
  playback,
  polyline,
  probe,
  readoutTable,
  segmented,
  select,
  step,
  stepNote,
  ticks,
  type Frame,
} from './plot';

/** Place annotations in the data rectangle, leaving the title, axes and
 * legends their own margins. Only the label moves, never its anchor. */
function annotation(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  occupied: DOMRect[],
  text: string,
  x: number,
  y: number,
  nx: number,
  ny: number,
  size: number,
) {
  if (
    x < f.left - 0.1 ||
    x > f.left + f.width + 0.1 ||
    y < f.top - 0.1 ||
    y > f.top + f.height + 0.1
  )
    return;
  const w = ctx.measureText(text).width + 6;
  const h = size + 6;
  if (w > f.width || h > f.height) return;
  for (const [dist, offset] of [
    [1, 0],
    [1, 1],
    [1, -1],
    [2, 0],
    [2, 1],
    [2, -1],
    [-1, 0],
    [-1, 1],
    [-1, -1],
  ]) {
    const cx = x + nx * dist * (8 + w / 2) - ny * offset * w;
    const cy = y + ny * dist * (8 + h / 2) + nx * offset * h;
    const box = new DOMRect(
      Math.max(f.left, Math.min(cx - w / 2, f.left + f.width - w)),
      Math.max(f.top, Math.min(cy - h / 2, f.top + f.height - h)),
      w,
      h,
    );
    if (
      occupied.some(
        (other) =>
          box.left < other.right &&
          box.right > other.left &&
          box.top < other.bottom &&
          box.bottom > other.top,
      )
    )
      continue;
    if (x > box.left && x < box.right && y > box.top && y < box.bottom)
      continue;
    occupied.push(box);
    const midX = box.x + w / 2,
      midY = box.y + h / 2;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(midX, midY);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#ffffff96';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK.canvas;
    ctx.fillStyle = INK.bright;
    ctx.strokeText(text, midX, midY);
    ctx.fillText(text, midX, midY);
    ctx.restore();
    return;
  }
}

function wavelengthTicks(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  points: XY[],
  center: XY,
  occupied: DOMRect[],
  size: number,
) {
  ctx.save();
  ctx.font = `${size}px ui-monospace, monospace`;
  ctx.strokeStyle = INK.text;
  const compact = f.width < 310;
  for (const w of [
    460, 480, 490, 500, 510, 520, 540, 560, 580, 600, 620, 700,
  ]) {
    const i =
      (w - gamutData.spectralLocus.start) / gamutData.spectralLocus.step;
    const [x, y] = points[i];
    const dx = x - center[0],
      dy = center[1] - y;
    const length = Math.hypot(dx, dy);
    const nx = dx / length,
      ny = dy / length;
    const sx = f.sx(x),
      sy = f.sy(y);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + nx * 6, sy + ny * 6);
    ctx.stroke();
    if (!compact || (w - 460) % 40 === 0)
      annotation(ctx, f, occupied, String(w), sx, sy, nx, ny, size);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ gamuts
// Present delivery, working and camera gamuts first. Keep the original
// playback indices stable. A transfer function cannot add an xy triangle:
// BT.709 and sRGB share primaries, as do BT.2020 and Nikon N-Gamut.
const gamutChoices = [
  { id: 'srgb-linear', name: 'BT.709', cycle: 0 },
  { id: 'p3-linear', name: 'P3-D65', cycle: 1 },
  { id: 'rec2020-linear', name: 'BT.2020', cycle: 3 },
  { id: 'dwg-linear', name: 'DaVinci Wide Gamut', cycle: 8 },
  { id: 'acescg', name: 'ACES AP1', cycle: 5 },
  { id: 'aces2065-1', name: 'ACES AP0', cycle: 9 },
  { id: 'camera-arri4', name: 'ARRI Wide Gamut 4', cycle: 7 },
  { id: 'camera-sgamut3cine', name: 'Sony S-Gamut3.Cine', cycle: 10 },
  { id: 'camera-redwide', name: 'REDWideGamutRGB', cycle: 11 },
  { id: 'camera-canon', name: 'Canon Cinema Gamut', cycle: 12 },
  { id: 'camera-arri3', name: 'ARRI Wide Gamut 3', cycle: 13 },
  { id: 'camera-sgamut3', name: 'Sony S-Gamut3', cycle: 6 },
  { id: 'camera-vgamut', name: 'Panasonic V-Gamut', cycle: 14 },
  { id: 'camera-blackmagic', name: 'Blackmagic Wide Gamut', cycle: 15 },
  { id: 'camera-dgamut', name: 'DJI D-Gamut', cycle: 16 },
  { id: 'a98rgb-linear', name: 'Adobe RGB (1998)', cycle: 2 },
  { id: 'prophoto-linear', name: 'ProPhoto RGB', cycle: 4 },
];
/** Native primaries and adopted white, before chromatic adaptation. */
export const gamutPrimaries = [...gamutChoices]
  .sort((a, b) => a.cycle - b.cycle)
  .map((gamut) => {
    const space = Color.Space.get(gamut.id);
    const m = space.M.toXYZ;
    const xy = [0, 1, 2].map((c) => xyzToXy([m[0][c], m[1][c], m[2][c]]));
    return { ...gamut, xy, white: xyzToXy(space.white) };
  });

const daylight = Array.from({ length: 60 }, (_, i) =>
  daylightXy(4000 + (21000 * i) / 59),
);

type Plane = 'xy' | 'uv';
const toPlane =
  (plane: Plane) =>
  (p: XY): XY =>
    plane === 'uv' ? xyToUvPrime(p) : p;
const fromPlane =
  (plane: Plane) =>
  (p: XY): XY =>
    plane === 'uv' ? uvPrimeToXy(p) : p;
const locus10 = OBSERVER_1964.xyz.map(([x, y, z]) => xyzToXy([x, y, z]));

/** CCT and Duv refer to the CIE 1960 uv locus. Only report them within
 * the supported distance, even if a more distant normal can be found. */
function probeReading(xy: XY, gamut: (typeof gamutPrimaries)[number]) {
  const region = visibleRegion(xy);
  const physical = region !== 'outside';
  const nearest = physical ? cctDuv(xy) : null;
  return {
    xy,
    uv: xyToUvPrime(xy),
    region,
    gamutRegion: physical ? classifyChromaticity(gamut.xy, xy) : null,
    whiteDistance: physical ? chromaticityDistance(xy, gamut.white) : null,
    temperature: nearest && Math.abs(nearest.duv) <= 0.05 ? nearest : null,
    tooDistant: !!nearest && Math.abs(nearest.duv) > 0.05,
  };
}

// Legends have a separate margin from the numeric scale. The probe and
// the renderer must agree on this rectangle at every zoom.
const stackedLegendWidth = 640;
export function chromaticityFrame(width: number, height: number, x: XY, y: XY) {
  const pad =
    width < stackedLegendWidth
      ? { left: 52, right: 24, top: 38, bottom: 88 }
      : { left: 64, right: 48, top: 52, bottom: 52 };
  return frame(width, height, x, y, pad, true);
}

function horseshoe({
  host,
  controls,
  readout,
  measure,
  describePlate,
  provideCsv,
}: FigureContext) {
  let gamutIndex = 0;
  let comparison = gamutPrimaries.find((g) => g.id === 'p3-linear')!;
  let view: 'primaries' | 'full' | 'zoom' = 'primaries';
  let plane: Plane = 'uv';
  let showTen = false;
  let point: XY | null = null;
  let locked = false;
  const references: { id: string; name: string; xy: XY | null }[] = [
    { id: 'free', name: '自由取点', xy: null },
    { id: 'manual', name: '输入 xy', xy: D65_XY },
    { id: 'd65', name: 'D65 白点', xy: D65_XY },
    {
      id: 'aces-white',
      name: 'ACES 白点',
      xy: gamutPrimaries.find((g) => g.id === 'aces2065-1')!.white,
    },
    { id: 'planck6504', name: '6504 K 黑体', xy: blackbodyXy(6504) },
    { id: 'planck99000', name: '99000 K 黑体', xy: blackbodyXy(99000) },
  ];
  let reference = references[0];
  const metricsFor = (gamut: typeof comparison) => ({
    xy: compareGamuts(gamut.xy, comparison.xy),
    uv: compareGamuts(
      gamut.xy.map(xyToUvPrime),
      comparison.xy.map(xyToUvPrime),
    ),
  });
  const percent = (v: number) => (100 * v).toFixed(2) + '%';
  describePlate(() => {
    const gamut = gamutPrimaries[gamutIndex];
    const result = metricsFor(gamut)[plane];
    return {
      notes: `${plane === 'xy' ? 'xy' : 'u′v′'} · ${gamut.name} 相对 ${comparison.name}，面积比 ${percent(result.ratio)}，交集覆盖率 ${percent(result.coverage)}。分母为对照三角形面积，包含虚基色，未计亮度。`,
    };
  });
  provideCsv(
    `导出 ${gamutPrimaries.length} 种色域的原生基色、白点、面积比和覆盖率，所选行附带当前取样坐标`,
    () =>
      gamutPrimaries.map((gamut, index) => {
        const result = metricsFor(gamut);
        const [red, green, blue] = gamut.xy;
        const [redUv, greenUv, blueUv, whiteUv, referenceWhiteUv] = [
          red,
          green,
          blue,
          gamut.white,
          comparison.white,
        ].map(xyToUvPrime);
        const reading =
          index === gamutIndex && point ? probeReading(point, gamut) : null;
        return {
          gamut: gamut.name,
          selected: index === gamutIndex,
          reference: comparison.name,
          red_x: red[0],
          red_y: red[1],
          green_x: green[0],
          green_y: green[1],
          blue_x: blue[0],
          blue_y: blue[1],
          white_x: gamut.white[0],
          white_y: gamut.white[1],
          xy_area_ratio: result.xy.ratio,
          xy_coverage: result.xy.coverage,
          uv_prime_area_ratio: result.uv.ratio,
          uv_prime_coverage: result.uv.coverage,
          probe_x: reading?.xy[0] ?? null,
          probe_y: reading?.xy[1] ?? null,
          probe_u_prime: reading?.uv[0] ?? null,
          probe_v_prime: reading?.uv[1] ?? null,
          probe_visible_region: reading?.region ?? null,
          probe_gamut_region: reading?.gamutRegion ?? null,
          probe_cct_K: reading?.temperature?.cct ?? null,
          probe_duv: reading?.temperature?.duv ?? null,
          probe_delta_uv_prime_white: reading?.whiteDistance ?? null,
          // Keep the original columns stable and expose both sets of native
          // coordinates displayed in the table, including the comparison white.
          gamut_id: gamut.id,
          reference_id: comparison.id,
          red_u_prime: redUv[0],
          red_v_prime: redUv[1],
          green_u_prime: greenUv[0],
          green_v_prime: greenUv[1],
          blue_u_prime: blueUv[0],
          blue_v_prime: blueUv[1],
          white_u_prime: whiteUv[0],
          white_v_prime: whiteUv[1],
          reference_white_x: comparison.white[0],
          reference_white_y: comparison.white[1],
          reference_white_u_prime: referenceWhiteUv[0],
          reference_white_v_prime: referenceWhiteUv[1],
        };
      }),
    () => cycle.pause(),
  );
  const gamutInfo = el('div', { class: 'readout-list' });
  const probeInfo = el('div', { class: 'readout-list' });
  const outsideView = el(
    'p',
    { class: 'step-note', hidden: true },
    '取样点在当前视野外，读数仍保留。',
  );
  const metrics = el('div', { class: 'readout-list gamut-metrics' });
  const selectedSelect = select(
    '所选色域',
    gamutChoices,
    gamutPrimaries[gamutIndex].id,
    (id) => {
      cycle.pause();
      cycle.set(gamutChoices.find((g) => g.id === id)!.cycle);
    },
  );
  const selectedInput = selectedSelect.querySelector('select')!;
  const compareSelect = select(
    '对照色域',
    gamutChoices,
    comparison.id,
    (id) => {
      cycle.pause();
      comparison = gamutPrimaries.find((g) => g.id === id)!;
      update();
    },
  );
  readout.append(
    el(
      'div',
      { class: 'readout-list' },
      selectedSelect,
      compareSelect,
      gamutInfo,
    ),
    metrics,
    el('div', { class: 'readout-list' }, probeInfo, outsideView),
  );
  const frameFor = (width: number, height: number) => {
    const ranges: Record<Plane, [[number, number], [number, number]][]> = {
      xy: [
        [
          [0, 0.8],
          [0, 0.9],
        ],
        [
          [0.24, 0.56],
          [0.23, 0.46],
        ],
      ],
      uv: [
        [
          [0, 0.65],
          [0, 0.62],
        ],
        [
          [0.16, 0.34],
          [0.38, 0.56],
        ],
      ],
    };
    const [x, y] = ranges[plane][view === 'zoom' ? 1 : 0];
    if (view === 'primaries') {
      // Work in the chosen plane: imaginary primaries can have negative y or v′.
      const vertices = [...gamutPrimaries[gamutIndex].xy, ...comparison.xy].map(
        toPlane(plane),
      );
      for (const [axis, bounds] of [x, y].entries()) {
        const values = vertices.map((p) => p[axis]);
        const min = Math.min(...values),
          max = Math.max(...values);
        if (min < bounds[0] + 0.01)
          bounds[0] = Math.floor((min - 0.02) * 10) / 10;
        if (max > bounds[1] - 0.01)
          bounds[1] = Math.ceil((max + 0.02) * 10) / 10;
      }
    }
    return chromaticityFrame(width, height, x, y);
  };
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const f = frameFor(width, height);
      const zoomed = view === 'zoom';
      const P = toPlane(plane);
      const names = plane === 'uv' ? ['u′', 'v′'] : ['x', 'y'];
      const shape = locus.map(P);
      drawFill(
        ctx,
        f,
        visibleBoundary.map(P),
        fromPlane(plane),
        plane,
        zoomed ? 0.55 : 0.85,
      );
      const step = zoomed ? 0.04 : 0.1;
      axes(ctx, f, {
        xTicks: ticks(f.x[0], f.x[1], step),
        yTicks: ticks(f.y[0], f.y[1], step),
        xLabel: names[0],
        yLabel: names[1],
        xFormat: (v) => v.toFixed(zoomed ? 2 : 1),
        yFormat: (v) => v.toFixed(zoomed ? 2 : 1),
      });
      polyline(ctx, f, [...shape, shape[0]], '#ffffffb0', 1.2);
      if (showTen) {
        const ten = locus10.map(P);
        polyline(ctx, f, [...ten, ten[0]], '#f0b35e', 1.2, [5, 3]);
      }
      const planck = planckianLocus().map(P);
      polyline(ctx, f, planck, '#161616', 2.2);
      polyline(ctx, f, planck, '#f6f1e8', 1.2);
      polyline(ctx, f, daylight.map(P), '#7ea6e8', 1.4, [4, 3]);
      const gamut = gamutPrimaries[gamutIndex];
      if (comparison.id !== gamut.id) {
        const reference = comparison.xy.map(P);
        const path = [...reference, reference[0]];
        polyline(ctx, f, path, INK.canvas, 3.5, [6, 4]);
        polyline(ctx, f, path, '#ffdb90', 1.8, [6, 4]);
      }
      const triangle = gamut.xy.map(P);
      polyline(ctx, f, [...triangle, triangle[0]], INK.canvas, 3.5);
      polyline(ctx, f, [...triangle, triangle[0]], INK.bright, 1.8);
      // Draw numbers above lines while preserving the positions of the primaries.
      const occupied: DOMRect[] = [];
      const size = chartFont(width, 11);
      if (!zoomed) {
        wavelengthTicks(ctx, f, shape, P(D65_XY), occupied, size);
        const first = shape[0],
          last = shape[shape.length - 1];
        label(
          ctx,
          '紫线',
          f.sx((first[0] + last[0]) / 2) + 3,
          f.sy((first[1] + last[1]) / 2) + 12,
          INK.text,
          'left',
          11,
        );
      }
      for (const t of [2000, 2500, 3000, 4000, 5000, 6500, 10000]) {
        const line = isotherm(t, 0.02).map(P);
        polyline(ctx, f, line, '#f6f1e8a0', 1);
        // Retain all isotherms. The warm end has too little room for
        // adjacent temperature labels on a narrow, magnified xy diagram.
        const annotate = zoomed
          ? f.width >= 420 || [2000, 4000, 6500, 10000].includes(t)
          : f.width >= 340 && (t === 2000 || t === 10000);
        if (annotate) {
          const [x, y] = line[1];
          ctx.save();
          ctx.font = `${size}px ui-monospace, monospace`;
          annotation(
            ctx,
            f,
            occupied,
            `${t} K`,
            f.sx(x),
            f.sy(y),
            0.7,
            -0.7,
            size,
          );
          ctx.restore();
        }
      }
      // White points are native to each RGB space. Draw the comparison
      // square first, so it remains identifiable when both whites coincide.
      ctx.save();
      ctx.beginPath();
      ctx.rect(f.left, f.top, f.width, f.height);
      ctx.clip();
      for (const [i, item] of [comparison, gamut].entries()) {
        const [x, y] = P(item.white);
        const cx = f.sx(x);
        const cy = f.sy(y);
        ctx.beginPath();
        if (i === 1) ctx.arc(cx, cy, 3.5, 0, 2 * Math.PI);
        else ctx.rect(cx - 7, cy - 7, 14, 14);
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = INK.canvas;
        ctx.stroke();
        ctx.lineWidth = 1.75;
        ctx.strokeStyle = i === 1 ? INK.bright : '#ffdb90';
        ctx.stroke();
      }
      ctx.restore();
      // The data rectangle fits the selected primaries. The legend belongs
      // to the canvas so it stays put when the coordinate range changes.
      const selectedName = '— ' + gamut.name;
      const referenceName = '┄ ' + comparison.name;
      // Two long camera names can collide on a phone. Reserve two lines
      // inside the same top margin to keep the plotted coordinates fixed.
      ctx.save();
      ctx.font = labelFont(size + 1);
      const separate =
        width < stackedLegendWidth &&
        gamut.id !== comparison.id &&
        ctx.measureText(selectedName).width +
          ctx.measureText(referenceName).width >
          width - 44;
      ctx.restore();
      label(
        ctx,
        selectedName,
        16,
        separate ? 9 : 14,
        INK.bright,
        'left',
        size + 1,
      );
      if (gamut.id !== comparison.id) {
        const narrow = width < stackedLegendWidth;
        const top = separate ? 25 : 14;
        label(
          ctx,
          referenceName,
          narrow ? width - 14 : 16,
          narrow ? top : 35,
          '#ffdb90',
          narrow ? 'right' : 'left',
          size + 1,
        );
      }
      const loci = '— 普朗克轨迹  ┄ CIE 日光轨迹';
      const isotherms = `等色温线 ±0.02 Duv${showTen ? '  ┄ CIE 1964 10° 轨迹' : ''}`;
      if (width < stackedLegendWidth) {
        label(ctx, loci, 20, height - 32);
        label(ctx, isotherms, 20, height - 15);
      } else {
        label(ctx, loci, width - 20, 14, INK.text, 'right', size);
        label(ctx, isotherms, width - 20, 35, INK.text, 'right', size);
      }
      outsideView.hidden = true;
      if (point) {
        const [px, py] = P(point);
        const inView =
          px >= f.x[0] && px <= f.x[1] && py >= f.y[0] && py <= f.y[1];
        outsideView.hidden = inView;
        if (inView) crosshair(ctx, f, f.sx(px), f.sy(py));
      }
      plot.canvas.dataset.gamut = gamut.id;
      plot.canvas.dataset.comparison = comparison.id;
      plot.canvas.dataset.plane = plane;
      plot.canvas.setAttribute(
        'aria-description',
        `${names[0]} ${f.x.join(' 至 ')}，${names[1]} ${f.y.join(' 至 ')}`,
      );
    },
    'CIE 色度图：光谱轨迹、普朗克轨迹与色域三角形；指针或方向键读取坐标',
  );
  const updateProbe = () => {
    const gamut = gamutPrimaries[gamutIndex];
    if (!point) {
      const result = metricsFor(gamut)[plane];
      const label = plane === 'xy' ? 'xy' : 'u′v′';
      measure(
        ['所选色域', gamut.name],
        ['对照色域', comparison.name],
        [label + ' 面积比', percent(result.ratio)],
        [label + ' 覆盖率', percent(result.coverage)],
      );
      probeInfo.replaceChildren(
        el('strong', {}, '色度取样'),
        el('span', { class: 'muted' }, '在图中选取要读取的位置'),
      );
      return;
    }
    const reading = probeReading(point, gamut);
    const coords = plane === 'xy' ? point : reading.uv;
    const keys = plane === 'xy' ? ['x', 'y'] : ['u′', 'v′'];
    measure(
      [
        (locked ? '已锁定' : reference.name) + ' · ' + keys[0],
        formatReadout(coords[0]),
      ],
      [keys[1], formatReadout(coords[1])],
      [
        reading.region === 'outside' ? '非物理刺激' : 'CCT',
        reading.temperature ? Math.round(reading.temperature.cct) + ' K' : '—',
      ],
      [
        'Duv',
        reading.temperature
          ? formatReadout(reading.temperature.duv, 4, true)
          : '—',
      ],
    );
    const rows = [
      `x ${formatReadout(point[0])}  y ${formatReadout(point[1])}`,
      `u′ ${formatReadout(reading.uv[0])}  v′ ${formatReadout(reading.uv[1])}`,
    ];
    if (reading.whiteDistance !== null) {
      if (reading.region === 'boundary') rows.push('接近可见色度边界');
      if (reading.temperature) {
        const { cct, duv } = reading.temperature;
        rows.push(
          `CCT ${Math.round(cct)} K  Duv ${formatReadout(duv, 4, true)}`,
        );
      } else
        rows.push(
          reading.tooDistant
            ? 'CCT 未定义（|Duv| > 0.05）'
            : 'CCT 超出计算范围（1000–100000 K）',
        );
      rows.push(`距所选白点 Δu′v′ ${reading.whiteDistance.toFixed(5)}`);
      const gamutRegion = reading.gamutRegion;
      rows.push(
        gamutRegion === 'boundary'
          ? `接近 ${gamut.name} 色域边界`
          : `${gamutRegion === 'inside' ? '在' : '不在'} ${gamut.name} 色域内`,
      );
    } else rows.push('光谱轨迹外：非物理刺激');
    probeInfo.replaceChildren(
      el('strong', {}, locked ? '已锁定取样' : reference.name),
      ...rows.map((text) => el('span', {}, text)),
    );
  };
  const update = () => {
    const g = gamutPrimaries[gamutIndex];
    const regions = g.xy.map(visibleRegion);
    const boundary = regions.filter((r) => r === 'boundary').length;
    const outside = regions.filter((r) => r === 'outside').length;
    const rows = [...g.xy, g.white, comparison.white].map((p, i) => [
      ['R', 'G', 'B', '○ W', '□ W'][i],
      ...[...p, ...xyToUvPrime(p)].map((v) => formatReadout(v)),
    ]);
    gamutInfo.replaceChildren(
      el('strong', {}, '原生基色与白点'),
      readoutTable(['', 'x', 'y', 'u′', 'v′'], rows, 7),
      el(
        'span',
        { class: 'muted' },
        `基色位置 · 内部 ${3 - boundary - outside} · 近边界 ${boundary} · 外部 ${outside}`,
      ),
    );
    const { xy, uv } = metricsFor(g);
    metrics.replaceChildren(
      readoutTable(
        ['平面比较', 'xy', 'u′v′'],
        [
          ['面积比', percent(xy.ratio), percent(uv.ratio)],
          ['覆盖率', percent(xy.coverage), percent(uv.coverage)],
        ],
        9,
      ),
      el(
        'p',
        { class: 'step-note' },
        '面积比用所选三角形面积，覆盖率用交集面积，两者均除以对照面积。包含虚基色，未计亮度。',
      ),
    );
    updateProbe();
    plot.redraw();
  };
  const stopProbe = probe(
    plot.canvas,
    (p) => {
      if (reference.xy || locked) return;
      if (!p) point = null;
      else {
        // Use the current settings, not the last painted frame, so a probe
        // right after a view change maps through the new axes.
        const f = frameFor(plot.canvas.clientWidth, plot.canvas.clientHeight);
        if (
          p.x < f.left ||
          p.x > f.left + f.width ||
          p.y < f.top ||
          p.y > f.top + f.height
        )
          point = null;
        else point = fromPlane(plane)([f.ix(p.x), f.iy(p.y)]);
      }
      updateProbe();
      plot.redraw();
    },
    () => {
      if (!point) return null;
      const f = frameFor(plot.canvas.clientWidth, plot.canvas.clientHeight);
      const [x, y] = toPlane(plane)(point);
      return { x: f.sx(x), y: f.sy(y) };
    },
    () => {
      if (reference.xy || !point) return;
      locked = !locked;
      hint.hidden = locked;
      lockedHint.hidden = !locked;
      updateProbe();
    },
  );
  const cycle = playback({
    id: 'gamut-cycle',
    label: '色域',
    min: 0,
    max: gamutPrimaries.length - 1,
    step: 1,
    value: 0,
    speed: 0.4,
    format: (v) => gamutPrimaries[v].name,
    onChange: (next) => {
      if (next !== gamutIndex) {
        gamutIndex = next;
        selectedInput.value = gamutPrimaries[next].id;
        update();
      }
    },
  });
  // Keep the entered xy in the original plane. Switching to u′v′ changes
  // only the drawing, without rounding the input or moving the stimulus.
  const coordinates = D65_XY.map((value) =>
    el('input', {
      type: 'number',
      min: 0,
      max: 1,
      step: 'any',
      required: true,
      value,
      inputmode: 'decimal',
    }),
  );
  const entry = el(
    'form',
    { class: 'xy-entry', hidden: true },
    el('label', {}, 'x', coordinates[0]),
    el('label', {}, 'y', coordinates[1]),
    el('button', { type: 'submit', class: 'button' }, '定位'),
  );
  entry.addEventListener('submit', (event) => {
    event.preventDefault();
    reference.xy = [coordinates[0].valueAsNumber, coordinates[1].valueAsNumber];
    point = reference.xy;
    updateProbe();
    plot.redraw();
  });
  const hint = stepNote(
    '指向或用方向键取样，点击或回车锁定',
    '自由取点时轻点色度图',
  );
  const lockedHint = el(
    'span',
    { class: 'step-note', hidden: true },
    '取样已锁定，点击图表或回车解锁',
  );
  controls.append(
    step('', cycle.element),
    step(
      '坐标',
      segmented(
        '坐标',
        [
          { id: 'uv', name: 'u′v′' },
          { id: 'xy', name: 'xy' },
        ] as const,
        plane,
        (v) => {
          plane = v;
          updateProbe();
          plot.redraw();
        },
      ),
    ),
    step(
      '视野',
      segmented(
        '视野',
        [
          { id: 'primaries', name: '包含所选基色' },
          { id: 'full', name: '可见色度全图' },
          { id: 'zoom', name: '白点附近' },
        ] as const,
        view,
        (v) => {
          view = v;
          plot.redraw();
        },
      ),
    ),
    step(
      '',
      toggle('locus-10', '叠加 10° 轨迹', false, (on) => {
        showTen = on;
        plot.redraw();
      }),
    ),
    step(
      '',
      select('读数位置', references, reference.id, (id) => {
        reference = references.find((r) => r.id === id)!;
        locked = false;
        lockedHint.hidden = true;
        entry.hidden = id !== 'manual';
        hint.hidden = id !== 'free';
        point = reference.xy;
        updateProbe();
        plot.redraw();
      }),
      entry,
      hint,
      lockedHint,
    ),
  );
  update();
  return () => {
    stopProbe();
    cycle.destroy();
    plot.destroy();
  };
}

// ---------------------------------------------------------------- MacAdam
function ellipsePoints([x, y, a, b, theta]: number[], steps = 48): XY[] {
  const t = (theta * Math.PI) / 180;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const s = (i / steps) * Math.PI * 2;
    return [
      x + a * Math.cos(s) * Math.cos(t) - b * Math.sin(s) * Math.sin(t),
      y + a * Math.cos(s) * Math.sin(t) + b * Math.sin(s) * Math.cos(t),
    ];
  });
}
/** Major/minor axis ratio of a closed, evenly sampled outline (from its covariance). */
function axisRatio(points: XY[]) {
  const n = points.length - 1;
  const ring = points.slice(0, n);
  const mx = ring.reduce((s, p) => s + p[0], 0) / n,
    my = ring.reduce((s, p) => s + p[1], 0) / n;
  let a = 0,
    b = 0,
    c = 0;
  for (const [x, y] of ring) {
    a += (x - mx) ** 2;
    b += (x - mx) * (y - my);
    c += (y - my) ** 2;
  }
  const mean = (a + c) / 2,
    spread = Math.hypot((a - c) / 2, b);
  return Math.sqrt((mean + spread) / (mean - spread));
}
function macAdam({ host, controls, readout, measure }: FigureContext) {
  let t = 0;
  const ellipses = gamutData.macadam.ellipses.map((e) => {
    const xy = ellipsePoints(e, 240);
    const uv = xy.map(xyToUvPrime);
    const centerXy: XY = [e[0], e[1]];
    const centerUv = xyToUvPrime(centerXy);
    const enlarge = (points: XY[], c: XY) =>
      points.map(
        ([px, py]) => [c[0] + 10 * (px - c[0]), c[1] + 10 * (py - c[1])] as XY,
      );
    return {
      color: css(chromaticityColor(xyToXYZ(centerXy))),
      xy: enlarge(xy, centerXy),
      uv: enlarge(uv, centerUv),
      areaXy: area(xy),
      areaUv: area(uv),
      axisXy: axisRatio(xy),
      axisUv: axisRatio(uv),
    };
  });
  const ratio = (key: 'areaXy' | 'areaUv') => {
    const values = ellipses.map((e) => e[key]);
    return Math.max(...values) / Math.min(...values);
  };
  const axisStats = (key: 'axisXy' | 'axisUv') => {
    const values = ellipses.map((e) => e[key]).sort((a, b) => a - b);
    return [
      values[0],
      values[Math.floor(values.length / 2)],
      values[values.length - 1],
    ];
  };
  const [xyAxis, uvAxis] = [axisStats('axisXy'), axisStats('axisUv')];
  measure(
    ['xy 面积最大 / 最小', ratio('areaXy').toFixed(0) + '×'],
    ['u′v′ 面积最大 / 最小', ratio('areaUv').toFixed(0) + '×'],
    ['xy 轴比中位数', xyAxis[1].toFixed(2)],
    ['u′v′ 轴比中位数', uvAxis[1].toFixed(2)],
  );
  readout.append(
    el(
      'div',
      { class: 'readout-list' },
      el('strong', {}, '25 个椭圆的离散度'),
      readoutTable(
        ['', 'xy', 'u′v′'],
        [
          [
            '面积 最大/最小',
            `${ratio('areaXy').toFixed(0)}×`,
            `${ratio('areaUv').toFixed(0)}×`,
          ],
          ['长短轴比 中位', xyAxis[1].toFixed(2), uvAxis[1].toFixed(2)],
          [
            '长短轴比 范围',
            `${xyAxis[0].toFixed(1)}–${xyAxis[2].toFixed(1)}`,
            `${uvAxis[0].toFixed(1)}–${uvAxis[2].toFixed(1)}`,
          ],
        ],
      ),
    ),
  );
  const locusUv = locus.map(xyToUvPrime);
  const mix = (a: XY, b: XY): XY => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ];
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const f = frame(width, height, [0, 0.8], [0, 0.9], undefined, true);
      const shape = locus.map((p, i) => mix(p, locusUv[i]));
      const transition = t > 0 && t < 1;
      const name = t === 0 ? ['x', 'y'] : ['u′', 'v′'];
      axes(ctx, f, {
        xTicks: transition ? [] : ticks(0, 0.8, 0.1),
        yTicks: transition ? [] : ticks(0, 0.9, 0.1),
        xLabel: transition ? '坐标过渡示意' : name[0],
        yLabel: transition ? undefined : name[1],
        xFormat: (v) => v.toFixed(1),
        yFormat: (v) => v.toFixed(1),
      });
      polyline(ctx, f, [...shape, shape[0]], '#ffffff90', 1.2);
      for (const e of ellipses) {
        const points = e.xy.map((p, i) => mix(p, e.uv[i]));
        polyline(ctx, f, points, '#161616', 3);
        polyline(ctx, f, points, e.color, 1.6);
      }
      label(
        ctx,
        '椭圆放大 10 倍',
        f.left + 8,
        f.top + 12,
        INK.text,
        'left',
        11,
      );
      plot.canvas.dataset.progress = t.toFixed(2);
    },
    '麦克亚当椭圆在 xy 与 u′v′ 之间变换',
  );
  // Two states; the motion between them is only a transition.
  let frameId = 0;
  const goTo = (target: number) => {
    cancelAnimationFrame(frameId);
    const from = t;
    if (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      from === target
    ) {
      t = target;
      plot.redraw();
      return;
    }
    let start = 0;
    const tick = (time: number) => {
      start ||= time;
      const k = Math.min((time - start) / 600, 1);
      const eased = k * k * (3 - 2 * k);
      t = k === 1 ? target : from + (target - from) * eased;
      plot.redraw();
      if (k < 1) frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
  };
  controls.append(
    step(
      '坐标',
      segmented(
        '坐标',
        [
          { id: 'xy', name: 'xy' },
          { id: 'uv', name: 'u′v′' },
        ] as const,
        'xy',
        (v) => goTo(v === 'uv' ? 1 : 0),
      ),
    ),
  );
  return () => {
    cancelAnimationFrame(frameId);
    plot.destroy();
  };
}

// ---------------------------------------------------------------- hue lines
const primariesRgb = [
  { id: 'red', name: '红', rgb: [1, 0, 0] },
  { id: 'yellow', name: '黄', rgb: [1, 1, 0] },
  { id: 'green', name: '绿', rgb: [0, 1, 0] },
  { id: 'cyan', name: '青', rgb: [0, 1, 1] },
  { id: 'blue', name: '蓝', rgb: [0, 0, 1] },
  { id: 'magenta', name: '品红', rgb: [1, 0, 1] },
] as const;
/** Constant L and hue, chroma 0 → the primary's chroma, in the given Lab-like space. */
function hueLine(space: string, rgb: readonly number[], steps = 40) {
  const model = Color.Space.get(space);
  // These unit RGB vertices are linear BT.709 primaries and secondaries.
  const [L, a, b] = model
    .from('srgb-linear', [...rgb] as Vec3)
    .map((v) => v ?? 0);
  const xyz: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    xyz.push(model.to('xyz-d65', [L, a * s, b * s]) as Vec3);
  }
  return xyz;
}
function hueLines({ host, controls, readout, measure }: FigureContext) {
  let focus = 'blue';
  const clipping = el('span', { class: 'muted' });
  const lines = primariesRgb.map((p) => ({
    ...p,
    lab: hueLine('lab-d65', p.rgb),
    oklab: hueLine('oklab', p.rgb),
  }));
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const strip = 30;
      const f = frame(
        width,
        height - strip * 2 - 24,
        [0.1, 0.72],
        [0.02, 0.66],
        undefined,
        true,
      );
      drawFill(ctx, f, visibleBoundary, (p) => p, 'hue', 0.32);
      axes(ctx, f, {
        xTicks: ticks(0.1, 0.72, 0.1),
        yTicks: ticks(f.y[0], f.y[1], 0.1),
        xLabel: 'x',
        yLabel: 'y',
        xFormat: (v) => v.toFixed(1),
        yFormat: (v) => v.toFixed(1),
      });
      polyline(ctx, f, [...locus, locus[0]], '#ffffff70', 1);
      for (const line of lines) {
        const strong = line.id === focus;
        const color = css(line.rgb as unknown as Vec3);
        const lab = line.lab.map(xyzToXy),
          ok = line.oklab.map(xyzToXy);
        polyline(ctx, f, lab, '#161616', strong ? 4.5 : 3);
        polyline(ctx, f, lab, color, strong ? 2.4 : 1.2, [5, 4]);
        polyline(ctx, f, ok, '#161616', strong ? 4.5 : 3);
        polyline(ctx, f, ok, color, strong ? 2.4 : 1.2);
      }
      label(
        ctx,
        '┄ CIELAB    — Oklab',
        f.left + 8,
        f.top + 12,
        INK.text,
        'left',
        11,
      );
      // Ramps: grey → primary at constant hue and lightness.
      const focusLine = lines.find((l) => l.id === focus)!;
      const top = f.top + f.height + 44;
      const counts = (
        [
          ['CIELAB', focusLine.lab],
          ['Oklab', focusLine.oklab],
        ] as const
      ).map(([name, ramp], row) => {
        const y = top + row * (strip + 6);
        label(ctx, name, f.left, y + strip / 2, INK.text, 'left', 11);
        const x0 = f.left + 60,
          w = f.width - 60;
        let count = 0;
        ramp.forEach((xyz, i) => {
          const swatch = displayRgb(xyz);
          ctx.fillStyle = css(swatch.rgb);
          const x = x0 + (i / ramp.length) * w;
          ctx.fillRect(x, y, w / ramp.length + 1, strip);
          if (swatch.clipped) {
            count++;
            // A two-tone edge remains visible on both dark and bright clipped swatches.
            ctx.fillStyle = '#151515';
            ctx.fillRect(x, y + strip - 5, w / ramp.length + 1, 5);
            ctx.fillStyle = '#fff';
            ctx.fillRect(x, y + strip - 3, w / ramp.length + 1, 2);
          }
        });
        return `${name} ${count}/${ramp.length}`;
      });
      clipping.textContent = `${displayName} 裁剪色块 · ${counts.join('，')}`;
      plot.canvas.dataset.focus = focus;
      const selected = lines.find((line) => line.id === focus)!;
      measure(
        ['色带', selected.name],
        ['Lab 线 → Oklab h', signed(drift(selected.lab, 'oklab', 0.02))],
        ['Oklab 线 → Lab h', signed(drift(selected.oklab, 'lab-d65', 5))],
      );
    },
    'CIELAB 与 Oklab 的等色相线',
  );
  controls.append(
    step(
      '色带色相',
      segmented(
        '色带色相',
        primariesRgb.map((p) => ({ id: p.id, name: p.name })),
        'blue',
        (v) => {
          focus = v;
          plot.redraw();
        },
      ),
    ),
  );
  // Hue drift of each space's constant-hue line, measured in the other space.
  const hueOf = (space: string, xyz: Vec3) => {
    const [, a, b] = Color.Space.get(space)
      .from('xyz-d65', xyz)
      .map((v) => v ?? 0);
    return {
      chroma: Math.hypot(a, b),
      hue: (Math.atan2(b, a) * 180) / Math.PI,
    };
  };
  const drift = (line: Vec3[], space: string, minChroma: number) => {
    const end = hueOf(space, line[line.length - 1]).hue;
    let worst = 0;
    for (const xyz of line) {
      const { chroma, hue } = hueOf(space, xyz);
      if (chroma < minChroma) continue;
      const d = ((hue - end + 540) % 360) - 180;
      if (Math.abs(d) > Math.abs(worst)) worst = d;
    }
    return worst;
  };
  const signed = (v: number) => `${formatReadout(v, 1, true)}°`;
  readout.append(
    el(
      'div',
      { class: 'readout-list' },
      el('strong', {}, '最大色相漂移（相对端点）'),
      clipping,
      readoutTable(
        ['', 'Lab 线 → Oklab h', 'Oklab 线 → Lab h'],
        lines.map((line) => [
          line.name,
          signed(drift(line.lab, 'oklab', 0.02)),
          signed(drift(line.oklab, 'lab-d65', 5)),
        ]),
      ),
      el(
        'span',
        { class: 'muted' },
        '跳过 Oklab C < 0.02、CIELAB C*ab < 5 的近灰段。',
      ),
    ),
  );
  return () => plot.destroy();
}

const figures: FigureDef[] = [
  {
    id: 'cie1931',
    conditions: 'CIE 1931 2° · xy 与 CIE 1976 u′v′ · 原生白点，无适配',
    reading:
      '白色实线和圆点标出所选色域与白点，金色虚线和方框标出对照。光谱轨迹与紫线围成可见色度范围。',
    grade: 'reference',
    highlight:
      '选择摄影机色域，与 BT.709、P3-D65 或 BT.2020 的三角形对照。切换到 ACES AP0 或 AP1，可在白点附近比较 ACES 白点与 D65。色域三角形描述基色的色度边界，显示亮度和传递函数需另行指定。',
    provenance: {
      method: '独立数值对照',
      verification: `与 Colour Science 0.4.4 的 Ohno 2013 算法比较 7 个色度点，CCT 和 Duv 的绝对容差分别为 0.1 K 和 10⁻⁶。另用黑体光谱核对 9 条等色温线的两端（Duv = ±0.02），反算温度容差 0.001 K。用 SciPy 半空间求交核对 ${gamutPrimaries.length ** 2} 对色域在 xy 和 u′v′ 的面积比与覆盖率，绝对容差 10⁻⁹。`,
      data: 'CIE 1931 2° 采用 CIE 2019 原表（CC BY-SA 4.0），CIE 1964 10° 来自 Colour Science 0.4.4。基色取自各空间原生 RGB→XYZ 矩阵。BT.709 与 sRGB 共用基色，BT.2020 与 Nikon N-Gamut 共用基色，各绘制一次。',
      domain:
        '2° 与 10° 光谱轨迹均采用 360–830 nm、1 nm 网格。普朗克轨迹按 2° 观察者积分，CCT 与 Duv 取 CIE 1960 uv 最近点。D65 参考点取 xy (0.3127, 0.3290)。填色和物理刺激判断使用 2° 轨迹的凸包。xy 距边界约 0.00071 以内按三位小数基色的舍入量标为近边界，XYZ 为负时仍按域外处理。面积用各平面的原生基色三角形逐边求交，保留光谱轨迹外的顶点。视野缩放不改变面积或分母。',
      approximation: `底色在 ${displayName} 中裁剪负线性通道、将最大通道归一为 1，再混入暗底。10° 轨迹供叠加对照，基色与 CCT 使用 2°。`,
      reference:
        'CIE 15:2018，Ohno, LEUKOS 10(1), 2014。ProPhoto RGB 采用 CSS Color 4 的六位小数基色。',
      links: [
        {
          label: 'Academy · ACES2065-1 基色与白点',
          href: 'https://docs.acescentral.com/encodings/aces2065-1/',
        },
        {
          label: 'Blackmagic Design · DaVinci Wide Gamut',
          href: 'https://documents.blackmagicdesign.com/InformationNotes/DaVinci_Resolve_17_Wide_Gamut_Intermediate.pdf',
        },
        {
          label: 'W3C · ProPhoto RGB 基色',
          href: 'https://www.w3.org/TR/css-color-4/#predefined-prophoto-rgb',
        },
        {
          label: 'CIE 1931 2° · 1 nm 原始数据',
          href: 'https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer',
        },
      ],
    },
    mount: horseshoe,
  },
  whiteAdaptation,
  {
    id: 'macadam',
    conditions: 'MacAdam 1942 · 观察者 PGN · 25 个椭圆 ×10 · xy ↔ u′v′',
    reading:
      '每个椭圆表示一个中心色度周围配色结果的离散范围（放大 10 倍），颜色取自中心色度。外圈由光谱轨迹与紫线闭合。同一批椭圆可画在 xy 或 u′v′ 平面上。',
    grade: 'reference',
    highlight:
      '监看对色时，色度图上同样长的位移不一定同样明显。切换 xy 与 u′v′，观察椭圆大小和方向的变化。u′v′ 改善了尺度一致性，仍保留方向差异。',
    provenance: {
      method: '实验数据重绘',
      verification:
        '25 个椭圆来自单一观察者 PGN，图中轴长放大 10 倍。实验离散度不能直接用作显示器验收容差。',
      data: 'Wyszecki & Stiles 表 2(5.4.1) 计算值，经 Colour Science 0.4.4',
      domain: '椭圆在 xy 中按参数方程采样，u′v′ 中的形状由逐点射影变换得到',
      approximation:
        '长短轴比取采样轮廓协方差最大与最小特征值之比的平方根。动画中间帧仅示意坐标过渡。',
      reference: 'MacAdam, JOSA 32(5), 1942',
    },
    mount: macAdam,
  },
  {
    id: 'hue-lines',
    conditions:
      'CIELAB (D65) 与 Oklab · 等 L、等 h · 端点为 BT.709 三原色和三种二次色',
    reading: `虚线和实线分别是 CIELAB 与 Oklab 保持明度和色相角、从灰增加到端点色度的 xy 路径。下方色带在 ${displayName} 中预览，黑白底边标记被裁剪的色块。路径和漂移读数使用裁剪前的坐标。`,
    grade: 'reference',
    highlight:
      '降低蓝色灯光或服装的饱和度时，即使固定色相角，两个模型仍会给出不同的中间色。选择蓝色色带，对照 CIELAB 与 Oklab 的等 L、等 h 路径。蓝区分歧尤其明显。',
    provenance: {
      method: '模型对照',
      verification:
        '对 6 个端点分别在另一空间量出每条路径的最大色相漂移。跳过 Oklab C < 0.02 或 CIELAB C*ab < 5 的近灰段，避免色相角不稳定。',
      data: 'BT.709 三原色及青、品红、黄三种二次色',
      domain:
        '每条线保持端点的 L 与 h，色度线性增加；CIELAB 与 Oklab 均以 D65 为参考白',
      approximation: '漂移只说明两空间彼此不一致，哪条更接近视觉需对照实验数据',
      reference:
        'Hung & Berns, CR&A 20(5), 1995；Ebner & Fairchild, CIC 6, 1998；Ottosson, Oklab, 2020',
    },
    mount: hueLines,
  },
];
export const groups: FigureGroup[] = [{ figures }];
