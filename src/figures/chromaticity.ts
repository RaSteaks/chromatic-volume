import { canvasSettings, displayName, linearToDisplay } from '../display';
import Color from 'colorjs.io';
import gamutData from '../data/gamuts.json' with { type: 'json' };
import { el, toggle } from '../dom';
import type { Vec3 } from '../model';
import { multiply, xyToXYZ, xyzToXy, type Mat3 } from '../science/linear';
import { XY_BOUNDARY_TOLERANCE } from '../science/chromaticity';
import {
  blackbodyXy,
  cctDuv,
  daylightXy,
  isotherm,
  OBSERVER_1964,
  uvPrimeToXy,
  xyToUvPrime,
} from '../science/spectral';
import '../spaces';
import type { FigureContext, FigureDef, FigureGroup } from './page';
import { whiteAdaptation } from './white-adaptation';
import {
  axes,
  chromaticityColor,
  createCanvas,
  crosshair,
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
  step,
  stepNote,
  ticks,
  type Frame,
} from './plot';

type XY = [number, number];
const locus = gamutData.spectralLocus.xy as XY[];

// --------------------------------------------------------------- horseshoe fill
const XYZ_TO_LINEAR: Mat3 = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];
const encode = (v: number) =>
  v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
// Count a vertex only on the edge extending above the scanline. This keeps
// the same even-odd boundary rule for the probe and the raster.
function horizontalIntersections(polygon: XY[], y: number) {
  const intersections: number[] = [];
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i],
      [xj, yj] = polygon[j];
    if (yi > y !== yj > y)
      intersections.push(((xj - xi) * (y - yi)) / (yj - yi) + xi);
  }
  return intersections;
}

function classifyChromaticity(polygon: XY[], point: XY) {
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length];
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const lengthSquared = dx * dx + dy * dy;
    const px = point[0] - a[0],
      py = point[1] - a[1];
    const t = lengthSquared
      ? Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSquared))
      : 0;
    if ((px - t * dx) ** 2 + (py - t * dy) ** 2 <= XY_BOUNDARY_TOLERANCE ** 2)
      return 'boundary';
  }
  const crossings = horizontalIntersections(polygon, point[1]);
  return crossings.filter((x) => point[0] < x).length % 2
    ? 'inside'
    : 'outside';
}
const fillCache = new Map<string, HTMLCanvasElement>();
/** Raster of displayable chromaticities inside a polygon given in plot units. */
function horseshoeFill(
  f: Frame,
  polygon: XY[],
  toXy: (p: XY) => XY,
  key: string,
  opacity = 1,
) {
  const scale = 0.5;
  const w = Math.max(1, Math.round(f.width * scale)),
    h = Math.max(1, Math.round(f.height * scale));
  const cacheKey = `${key}|${w}|${h}|${f.x}|${f.y}|${opacity}`;
  let image = fillCache.get(cacheKey);
  if (!image) {
    image = document.createElement('canvas');
    image.width = w;
    image.height = h;
    // Filled in the display space, so a Display P3 canvas shows chromaticities beyond sRGB.
    const ctx = image.getContext('2d', canvasSettings)!;
    const data = ctx.createImageData(w, h, canvasSettings);
    for (let py = 0; py < h; py++) {
      const row = f.y[1] - ((py + 0.5) / h) * (f.y[1] - f.y[0]);
      // All pixels in this row cross the same edges. Keep the pixel-centre
      // comparisons in plot units, including when the view crops the locus.
      const crossings = horizontalIntersections(polygon, row).sort(
        (a, b) => a - b,
      );
      let edge = 0;
      for (let px = 0; px < w; px++) {
        const column = f.x[0] + ((px + 0.5) / w) * (f.x[1] - f.x[0]);
        while (edge < crossings.length && column >= crossings[edge]) edge++;
        if (edge === crossings.length) break;
        if (edge % 2 === 0) continue;
        const xyz = xyToXYZ(toXy([column, row]));
        const linear = linearToDisplay(multiply(XYZ_TO_LINEAR, xyz));
        const peak = Math.max(0, linear[0], linear[1], linear[2]) || 1;
        const o = (py * w + px) * 4;
        for (let c = 0; c < 3; c++) {
          data.data[o + c] = Math.round(
            encode(Math.max(0, linear[c]) / peak) * 255 * opacity +
              20 * (1 - opacity),
          );
        }
        data.data[o + 3] = 255;
      }
    }
    ctx.putImageData(data, 0, 0);
    if (fillCache.size > 12) fillCache.clear();
    fillCache.set(cacheKey, image);
  }
  return image;
}
function drawFill(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  polygon: XY[],
  toXy: (p: XY) => XY,
  key: string,
  opacity = 1,
) {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(
    horseshoeFill(f, polygon, toXy, key, opacity),
    f.left,
    f.top,
    f.width,
    f.height,
  );
  ctx.restore();
}
function wavelengthTicks(
  ctx: CanvasRenderingContext2D,
  f: Frame,
  points: XY[],
  center: XY = [0.33, 0.33],
  yTicks: number[] = [],
  marks = [460, 480, 490, 500, 510, 520, 540, 560, 580, 600, 620, 700],
) {
  ctx.save();
  ctx.font = '11px ui-monospace, monospace';
  ctx.fillStyle = INK.text;
  ctx.strokeStyle = INK.text;
  const compact = f.width < 340;
  for (const w of marks) {
    const i =
      (w - gamutData.spectralLocus.start) / gamutData.spectralLocus.step;
    const [x, y] = points[i];
    const dx = x - center[0],
      dy = y - center[1];
    const length = Math.hypot(dx, dy);
    const nx = dx / length,
      ny = dy / length;
    const sx = f.sx(x),
      sy = f.sy(y);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + nx * 6, sy - ny * 6);
    ctx.stroke();
    // Every tick remains on the locus. Space out the numbers near the green shoulder.
    if (compact && (w - 460) % 40 !== 0) continue;
    ctx.textAlign = nx > 0.2 ? 'left' : nx < -0.2 ? 'right' : 'center';
    ctx.textBaseline = ny > 0.2 ? 'bottom' : ny < -0.2 ? 'top' : 'middle';
    let labelX = sx + nx * 9;
    if (
      compact &&
      ctx.textAlign === 'right' &&
      labelX - ctx.measureText(String(w)).width < f.left
    ) {
      ctx.textAlign = 'left';
      labelX = sx + 5;
    }
    const labelY = sy - ny * 9;
    // A number left of the plot shares the column of y-axis tick labels; where
    // it would sit on one (520 nm beside the top tick), start it inside the plot.
    const textWidth = ctx.measureText(String(w)).width;
    const leftEdge =
      ctx.textAlign === 'right'
        ? labelX - textWidth
        : ctx.textAlign === 'center'
          ? labelX - textWidth / 2
          : labelX;
    const midY =
      ctx.textBaseline === 'bottom'
        ? labelY - 5.5
        : ctx.textBaseline === 'top'
          ? labelY + 5.5
          : labelY;
    if (
      leftEdge < f.left &&
      yTicks.some((v) => Math.abs(f.sy(v) - midY) < 11)
    ) {
      ctx.textAlign = 'left';
      labelX = f.left + 3;
    }
    if (compact) {
      // Some labels sit on the bright spectral fill at phone sizes.
      ctx.save();
      ctx.lineWidth = 3;
      ctx.strokeStyle = INK.canvas;
      ctx.strokeText(String(w), labelX, labelY);
      ctx.restore();
    }
    ctx.fillText(String(w), labelX, labelY);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ gamuts
const gamuts = [
  { id: 'srgb-linear', name: 'sRGB / Rec.709' },
  { id: 'p3-linear', name: 'Display P3' },
  { id: 'a98rgb-linear', name: 'Adobe RGB (1998)' },
  { id: 'rec2020-linear', name: 'Rec.2020' },
  { id: 'prophoto-linear', name: 'ProPhoto RGB' },
  { id: 'acescg', name: 'ACES AP1' },
  { id: 'camera-sgamut3', name: 'S-Gamut3' },
  { id: 'camera-arri4', name: 'ARRI Wide Gamut 4' },
  { id: 'dwg-linear', name: 'DaVinci Wide Gamut' },
];
/** Native primaries (no white-point adaptation) from each space's own matrix. */
function primaries(id: string): XY[] {
  const M = (Color.Space.get(id) as unknown as { M: { toXYZ: number[][] } }).M
    .toXYZ;
  return [0, 1, 2].map((c) => xyzToXy([M[0][c], M[1][c], M[2][c]]));
}
const gamutPrimaries = gamuts.map((g) => ({ ...g, xy: primaries(g.id) }));

let planckian: XY[] | null = null;
const planckianLocus = () =>
  (planckian ??= Array.from({ length: 120 }, (_, i) =>
    blackbodyXy(1000 * 100 ** (i / 119)),
  ));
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

function horseshoe({ host, controls, readout }: FigureContext) {
  let gamutIndex = 0;
  let view: 'primaries' | 'full' | 'zoom' = 'primaries';
  let plane: Plane = 'uv';
  let showTen = false;
  let point: XY | null = null;
  const references: { id: string; name: string; xy: XY | null }[] = [
    { id: 'free', name: '自由取点', xy: null },
    { id: 'd65', name: 'D65 白点', xy: [0.3127, 0.329] },
    { id: 'planck6504', name: '6504 K 黑体', xy: blackbodyXy(6504) },
    { id: 'planck99000', name: '99000 K 黑体', xy: blackbodyXy(99000) },
  ];
  let reference = references[0];
  const gamutInfo = el('div', { class: 'readout-list' });
  const probeInfo = el('div', { class: 'readout-list' });
  readout.append(probeInfo, gamutInfo);
  // Below this width the legend needs its own lines beneath the axes.
  const stackedLegendWidth = 560;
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
      const vertices = gamutPrimaries[gamutIndex].xy.map(toPlane(plane));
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
    // Keep the legend out of the narrow plot; probing uses these same margins.
    const pad =
      width < stackedLegendWidth
        ? { left: 52, right: 24, top: 38, bottom: 88 }
        : undefined;
    return frame(width, height, x, y, pad, true);
  };
  const plot = createCanvas(
    host,
    (ctx, width, height) => {
      const f = frameFor(width, height);
      const zoomed = view === 'zoom';
      const P = toPlane(plane);
      const names = plane === 'uv' ? ['u′', 'v′'] : ['x', 'y'];
      const shape = locus.map(P);
      drawFill(ctx, f, shape, fromPlane(plane), plane, zoomed ? 0.55 : 0.85);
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
      if (!zoomed) {
        wavelengthTicks(
          ctx,
          f,
          shape,
          P([0.3127, 0.329]),
          ticks(f.y[0], f.y[1], step),
        );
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
      const planck = planckianLocus().map(P);
      polyline(ctx, f, planck, '#161616', 2.2);
      polyline(ctx, f, planck, '#f6f1e8', 1.2);
      polyline(ctx, f, daylight.map(P), '#7ea6e8', 1.4, [4, 3]);
      for (const t of [2000, 2500, 3000, 4000, 5000, 6500, 10000]) {
        const line = isotherm(t, 0.02).map(P);
        polyline(ctx, f, line, '#f6f1e8a0', 1);
        if (zoomed || t === 2000 || t === 10000) {
          const [x, y] = line[1];
          label(
            ctx,
            `${t} K`,
            f.sx(x) + 3,
            f.sy(y) - 6,
            INK.bright,
            'left',
            11,
          );
        }
      }
      const gamut = gamutPrimaries[gamutIndex];
      const triangle = gamut.xy.map(P);
      polyline(ctx, f, [...triangle, triangle[0]], '#161616', 3.2);
      polyline(ctx, f, [...triangle, triangle[0]], INK.bright, 1.6);
      // The data rectangle fits the selected primaries. The legend belongs
      // to the canvas so it stays put when the coordinate range changes.
      label(ctx, gamut.name, 20, 12, INK.bright, 'left', 13);
      const loci = '— 普朗克轨迹  ┄ CIE 日光轨迹';
      const isotherms = `等色温线 ±0.02 Duv${showTen ? '  ┄ CIE 1964 10° 轨迹' : ''}`;
      if (width < stackedLegendWidth) {
        label(ctx, loci, 20, height - 32);
        label(ctx, isotherms, 20, height - 15);
      } else {
        label(
          ctx,
          `${loci}  | ${isotherms}`,
          width - 20,
          12,
          INK.text,
          'right',
          11,
        );
      }
      if (point) {
        const [px, py] = P(point);
        crosshair(ctx, f, f.sx(px), f.sy(py));
      }
      plot.canvas.dataset.gamut = gamut.id;
      plot.canvas.dataset.plane = plane;
      plot.canvas.setAttribute(
        'aria-description',
        `${names[0]} ${f.x.join(' 至 ')}，${names[1]} ${f.y.join(' 至 ')}`,
      );
    },
    'CIE 色度图：光谱轨迹、普朗克轨迹与色域三角形；指针或方向键读取坐标',
  );
  const updateProbe = () => {
    if (!point) {
      probeInfo.replaceChildren(
        el('strong', {}, '读数'),
        el('span', { class: 'muted' }, '在图中选取要读取的位置'),
      );
      return;
    }
    const uv = xyToUvPrime(point);
    const region = classifyChromaticity(locus, point);
    const gamut = gamutPrimaries[gamutIndex];
    const rows = [
      `x ${formatReadout(point[0])}  y ${formatReadout(point[1])}`,
      `u′ ${formatReadout(uv[0])}  v′ ${formatReadout(uv[1])}`,
    ];
    if (region !== 'outside') {
      if (region === 'boundary') rows.push('接近可见色度边界');
      const result = cctDuv(point);
      if (!result) rows.push('CCT 超出计算范围（1000–100000 K）');
      else {
        const { cct, duv } = result;
        rows.push(
          Math.abs(duv) <= 0.05
            ? `CCT ${Math.round(cct)} K  Duv ${formatReadout(duv, 4, true)}`
            : 'CCT 未定义（|Duv| > 0.05）',
        );
      }
      const gamutRegion = classifyChromaticity(gamut.xy, point);
      rows.push(
        gamutRegion === 'boundary'
          ? `接近 ${gamut.name} 色域边界`
          : `${gamutRegion === 'inside' ? '在' : '不在'} ${gamut.name} 色域内`,
      );
    } else rows.push('光谱轨迹外：非物理刺激');
    probeInfo.replaceChildren(
      el('strong', {}, reference.xy ? reference.name : '读数'),
      ...rows.map((text) => el('span', {}, text)),
    );
  };
  const srgbArea = {
    xy: area(gamutPrimaries[0].xy),
    uv: area(gamutPrimaries[0].xy.map(xyToUvPrime)),
  };
  const update = () => {
    const g = gamutPrimaries[gamutIndex];
    const regions = g.xy.map((p) => classifyChromaticity(locus, p));
    const boundary = regions.filter((r) => r === 'boundary').length;
    const outside = regions.filter((r) => r === 'outside').length;
    gamutInfo.replaceChildren(
      el('strong', {}, `${g.name} 基色`),
      readoutTable(
        ['', 'x', 'y', 'u′', 'v′'],
        g.xy.map((p, i) => {
          const uv = xyToUvPrime(p);
          return [
            'RGB'[i],
            formatReadout(p[0]),
            formatReadout(p[1]),
            formatReadout(uv[0]),
            formatReadout(uv[1]),
          ];
        }),
        7,
      ),
      el(
        'span',
        {},
        `面积 / sRGB：xy ${((area(g.xy) / srgbArea.xy) * 100).toFixed(0)}%，u′v′ ${((area(g.xy.map(xyToUvPrime)) / srgbArea.uv) * 100).toFixed(0)}%`,
      ),
      el(
        'span',
        {},
        `基色位置 · 内部 ${3 - boundary - outside} · 近边界 ${boundary} · 外部 ${outside}`,
      ),
    );
    updateProbe();
    plot.redraw();
  };
  const stopProbe = probe(plot.canvas, (p) => {
    if (reference.xy) return;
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
  });
  const cycle = playback({
    id: 'gamut-cycle',
    label: '色域',
    min: 0,
    max: gamuts.length - 0.001,
    step: 0.001,
    value: 0,
    speed: 0.4,
    format: (v) => gamuts[Math.floor(v)].name,
    onChange: (v) => {
      const next = Math.floor(v);
      if (next !== gamutIndex) {
        gamutIndex = next;
        update();
      }
    },
  });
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
        point = reference.xy;
        updateProbe();
        plot.redraw();
      }),
      stepNote('自由取点时可指向画布或用方向键微调', '自由取点时轻点色度图'),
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
const area = (points: XY[]) =>
  Math.abs(
    points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0) / 2,
  );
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
function macAdam({ host, controls, readout }: FigureContext) {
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
  const [L, a, b] = model.from('srgb', [...rgb] as Vec3).map((v) => v ?? 0);
  const xyz: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    xyz.push(model.to('xyz-d65', [L, a * s, b * s]) as Vec3);
  }
  return xyz;
}
function hueLines({ host, controls, readout }: FigureContext) {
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
      drawFill(ctx, f, locus, (p) => p, 'hue', 0.32);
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
    conditions: 'CIE 1931 2° · u′v′ / xy · 原生白点，无适配',
    reading:
      '弧边是单色光的光谱轨迹，闭合两端的直边是紫线，表示两端光的混合。三角形连接所选基色。黑白双线为普朗克轨迹，蓝色虚线为日光轨迹，短线为等色温线。',
    grade: 'reference',
    highlight:
      '在「读数位置」切换 D65 与 6504 K 黑体，观察相近色温下的色度差异。两者的相关色温都约为 6504 K，D65 的 Duv 约为 +0.0032，黑体位于普朗克轨迹上。色域三角形描述基色的色度边界，显示亮度和传递函数需另行指定。',
    provenance: {
      method: '独立数值对照',
      verification:
        '与 Colour Science 0.4.4 的 Ohno 2013 算法比较 7 个色度点，CCT 和 Duv 的绝对容差分别为 0.1 K 和 10⁻⁶。另用黑体光谱核对 9 条等色温线的两端（Duv = ±0.02），反算温度容差 0.001 K。',
      data: 'CIE 1931 2° 与 CIE 1964 10° 标准观察者（Colour Science 0.4.4）；色域基色取自各空间的 RGB→XYZ 矩阵',
      domain:
        '2° 与 10° 光谱轨迹均采用 360–830 nm、1 nm 网格。普朗克轨迹按 2° 观察者积分，CCT 与 Duv 取 CIE 1960 uv 最近点。D65 参考点取 xy (0.3127, 0.3290)。xy 距边界约 0.00071 以内按三位小数基色的舍入量标为近边界。',
      approximation: `底色在 ${displayName} 中裁剪负线性通道、将最大通道归一为 1，再混入暗底。10° 轨迹供叠加对照，基色与 CCT 使用 2°。`,
      reference: 'CIE 15:2018；Ohno, LEUKOS 10(1), 2014',
      links: [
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
      'CIELAB (D65) 与 Oklab · 等 L、等 h · 端点为 sRGB 三原色和三种二次色',
    reading: `虚线和实线分别是 CIELAB 与 Oklab 保持明度和色相角、从灰增加到端点色度的 xy 路径。下方色带在 ${displayName} 中预览，黑白底边标记被裁剪的色块。路径和漂移读数使用裁剪前的坐标。`,
    grade: 'reference',
    highlight:
      '降低蓝色灯光或服装的饱和度时，即使固定色相角，两个模型仍会给出不同的中间色。选择蓝色色带，对照 CIELAB 与 Oklab 的等 L、等 h 路径。蓝区分歧尤其明显。',
    provenance: {
      method: '模型对照',
      verification:
        '对 6 个端点分别在另一空间量出每条路径的最大色相漂移。跳过 Oklab C < 0.02 或 CIELAB C*ab < 5 的近灰段，避免色相角不稳定。',
      data: 'sRGB 三原色及青、品红、黄三种二次色',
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
