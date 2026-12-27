import { describe, expect, test } from 'vitest';
import {
  decodeTransfer,
  encodeTransfer,
  gamuts,
} from '../src/color-management';
import {
  cameraPresets,
  decodeCamera,
  encodeCamera,
} from '../src/camera-transfers';
import { defaultState, type Vec3 } from '../src/model';
import {
  colorSources,
  convertColor,
  getTarget,
  plotGuides,
  targetPosition,
} from '../src/targets';
import { applyLut, parseCube, type CubeLut } from '../src/lut';
import { decodeState, encodeState, stateUrl } from '../src/state';
import { sectionLines } from '../src/volume-section';
import { D65 } from '../src/science/linear';
import {
  sampleColorimetry,
  sampleDifference,
  sampleReferences,
} from '../src/sample-analysis';

test('chromaticity omits black and nonphysical inputs but keeps bright colours before screen clipping', () => {
  const white = sampleColorimetry(
    [0.950455927, 1, 1.089057751],
    [1.4256838905, 1.5, 1.6335866265],
  );
  expect(white.output?.status).toBe('defined');
  expect(white.output?.xyz[1]).toBeGreaterThan(1);
  expect(white.deltaUv).toBeCloseTo(0, 9);
  for (const [xyz, status] of [
    [[0, 0, 0], 'black'],
    [[1e-14, 0, -1e-14], 'black'],
    [[1e-11, -1e-11, 0], 'outside'],
    [[0.4, 0.01, 0.59], 'outside'],
    [[Number.NaN, 0.2, 0.3], 'invalid'],
  ] as [Vec3, string][]) {
    const reading = sampleColorimetry(xyz, D65);
    expect(reading.input).toMatchObject({ xyz, status, xy: null, uv: null });
    expect(reading.deltaUv).toBeNull();
  }
  expect(sampleColorimetry([0.3, 0.4, 0.2], undefined).output).toBeNull();
});

test('SDR and HDR model contracts keep their own white and never assign a display luminance to camera Log', () => {
  const state = defaultState();
  state.source = 'rec1886';
  state.target = 'rec2100-pq';
  state.pinned = 1;
  const values: Vec3[] = [[0, 0, 0], D65];
  const data = { sourceXyz: values, outputXyz: values };
  const sdr = sampleDifference(state, 1, data)!;
  expect(sampleReferences(state)).toEqual({
    source: 100,
    output: 203,
    hdr: true,
  });
  // ST 2084 encodings of 100 and 203 cd/m², measured against its nonzero black.
  expect(sdr.inputITP).toBeCloseTo(365.81594, 4);
  expect(sdr.outputITP).toBeCloseTo(418.0953, 3);
  state.source = 'arri-logc4';
  const camera = sampleDifference(state, 1, data)!;
  expect(camera.inputITP).toBeNull();
  expect(camera.outputITP).toEqual(sdr.outputITP);
  state.source = 'rec2100-pq';
  state.target = 'lut';
  state.lutOutput = {
    gamut: 'srgb-linear',
    gamma: 'bt1886',
    white: 120,
    black: 0,
  };
  expect(sampleReferences(state)).toEqual({
    source: 203,
    output: 120,
    hdr: true,
  });
});

test('v1 Y′CbCr links retain the original signal convention on both sides and when reshared', () => {
  const old: Record<string, unknown> = {
    ...defaultState(),
    v: 1,
    target: 'ycbcr709',
    compare: 'ycbcr709',
  };
  delete old.selectedStage;
  delete old.exportSamples;
  const replay = decodeState(JSON.stringify(old))!;
  expect(replay).toMatchObject({
    target: 'ycbcr-srgb',
    compare: 'ycbcr-srgb',
    selectedStage: 'saturation',
  });
  const gray: Vec3 = [0.5, 0.5, 0.5];
  expect(convertColor(gray, getTarget(replay.target)!, 'srgb')).toEqual([
    0.5, 0, 0,
  ]);
  expect(convertColor([0.5, 0, 0], getTarget('srgb')!, replay.target)).toEqual(
    gray,
  );
  expect(encodeState(replay)).toContain('"v":3');
  expect(decodeState(encodeState(replay))).toEqual(replay);
  const current = decodeState(JSON.stringify({ ...old, v: 2 }))!;
  expect(current).toMatchObject({ target: 'ycbcr709', compare: 'ycbcr709' });
  expect(convertColor(gray, getTarget(current.target)!, 'srgb')[0]).toBeCloseTo(
    0.4501885294,
    10,
  );
});

test('sharing retains the selected Look stage, export sample set and only an explicit display request', () => {
  const state = defaultState();
  state.target = 'stages';
  state.plot = 'oklab';
  state.selectedStage = 'crosstalk';
  state.exportSamples = 'all';
  const explicit = new URL(stateUrl(state, 'https://example.test', 37, 'p3'));
  expect(explicit.searchParams.get('display')).toBe('p3');
  expect(explicit.searchParams.get('sample')).toBe('37');
  expect(decodeState(explicit.searchParams.get('state')!)).toEqual(state);
  expect(
    new URL(stateUrl(state, explicit.origin)).searchParams.has('display'),
  ).toBe(false);
  for (const invalid of [
    { selectedStage: 'absent' },
    { exportSamples: 'absent' },
    { v: 4 },
    { v: 3, lookSpace: 'cam16-ucs' },
    { v: 3, hdrPeak: 2000 },
    { v: 3, lutInput: { ...state.lutInput, gamut: 'acescg', gamma: 'hlg' } },
  ]) {
    expect(
      decodeState(JSON.stringify({ ...state, v: 2, ...invalid })),
    ).toBeNull();
  }
});

test('native curves retain their dark segment, exponent and limits', () => {
  expect(decodeTransfer(0.02, 'prophoto')).toBe(0.00125);
  expect(decodeTransfer(0.02, 'prophoto')).not.toBe(
    decodeTransfer(0.02, 'gamma18'),
  );
  expect(decodeTransfer(0.5, 'a98')).not.toBe(decodeTransfer(0.5, 'gamma22'));
  expect(decodeTransfer(0.04045, 'srgb')).toBeCloseTo(
    0.0031308049535603713,
    15,
  );
  expect(decodeTransfer(0.081, 'rec709')).toBeCloseTo(0.018, 15);
  expect(decodeTransfer(1.5, 'acescc')).toBe(65504);
  expect(encodeTransfer(0.01, 'prophoto')).toBeGreaterThan(0);
});
test.each([
  [2 ** -16, -0.3250592179953678],
  [0.00002, -0.3169437784379598],
  [2 ** -15, -0.3013698630136986],
])(
  'named ACEScc encodes AP1 %s using the normative shadow segment',
  (input, expected) => {
    const encoded = convertColor(
      [input, input, input],
      getTarget('acescc')!,
      'acescg',
    );
    encoded.forEach((value) => expect(value).toBeCloseTo(expected, 14));
    convertColor(encoded, getTarget('acescg')!, 'acescc').forEach((value) =>
      expect(value).toBeCloseTo(input, 14),
    );
  },
);
test('ACEScc stays monotonic across both shadow boundaries and fixes a real P3 lattice point', () => {
  for (const knee of [2 ** -16, 2 ** -15]) {
    const values = [knee - 1e-10, knee, knee + 1e-10].map(
      (value) =>
        convertColor([value, value, value], getTarget('acescc')!, 'acescg')[0],
    );
    expect(values[0]).toBeLessThan(values[1]);
    expect(values[1]).toBeLessThan(values[2]);
    expect(values[2] - values[0]).toBeLessThan(1e-6);
  }
  expect(
    convertColor([1 / 12, 0, 0], getTarget('acescc')!, 'p3')[2],
  ).toBeCloseTo(-0.3059946685432159, 12);
});
test.each(colorSources.map((source) => source.id))(
  '%s neutral grays have powerless HSL/HSV hue',
  (source) => {
    for (const target of ['hsl', 'hsv']) {
      for (const gray of [0, 0.5, 1]) {
        const coords = convertColor(
          [gray, gray, gray],
          getTarget(target)!,
          source,
        );
        expect(Number.isNaN(coords[0])).toBe(true);
        expect(coords[1]).toBe(0);
        expect(
          targetPosition(coords, getTarget(target)!).every(Number.isFinite),
        ).toBe(true);
      }
      const red = convertColor([1, 0, 0], getTarget(target)!, source);
      expect(Number.isFinite(red[0])).toBe(true);
      expect(red[1]).toBeGreaterThan(0.001);
    }
  },
);
test.each([true, false])(
  'model guides use the same coordinate transform (equal axes: %s)',
  (equalAxes) => {
    for (const [cartesian, polar, scale, chroma] of [
      ['oklab', 'oklch', 1, 0.4],
      ['lab', 'lch', 200, 100],
      ['luv', 'lchuv', 200, 140],
    ] as const) {
      const guides = plotGuides(getTarget(cartesian)!, equalAxes);
      const lightness = cartesian === 'oklab' ? 1 : 100;
      const bottom = equalAxes ? -lightness / (2 * scale) : -0.5;
      expect(guides.origin).toEqual([0, bottom, 0]);
      expect(guides.ends[1]).toEqual([0, -bottom, 0]);
      expect(guides.labels[0]).toContain(String(chroma));
      const cylindrical = plotGuides(getTarget(polar)!, equalAxes);
      cylindrical.ends.forEach((end, axis) =>
        end.forEach((v, channel) =>
          expect(v).toBeCloseTo(guides.ends[axis][channel], 12),
        ),
      );
    }
    for (const id of ['hsl', 'hsv']) {
      const guides = plotGuides(getTarget(id)!, equalAxes);
      expect(guides.origin).toEqual([0, -0.5, 0]);
      expect(guides.ends[1]).toEqual([0, 0.5, 0]);
      expect(guides.labels).toEqual([
        `S cos H 100`,
        `${id === 'hsl' ? 'L' : 'V'} 100`,
        'S sin H 100',
      ]);
    }
    const log = plotGuides(getTarget('acescc')!, equalAxes);
    expect(log.origin).toEqual([-0.5, -0.5, -0.5]);
    expect(log.originLabel).toBe('−0.36');
    expect(log.labels).toEqual(['R 0.56', 'G 0.56', 'B 0.56']);
    log.ends[0].forEach((v, i) =>
      expect(v).toBeCloseTo([0.5, -0.5, -0.5][i], 12),
    );
  },
);
test('decoding powerless hue leaves the source coordinates intact for later readouts', () => {
  const neutral: Vec3 = [0.5, 0, Number.NaN];
  expect(convertColor(neutral, getTarget('oklab')!, 'oklch')).toEqual([
    0.5, 0, 0,
  ]);
  expect(neutral).toEqual([0.5, 0, Number.NaN]);
  const identity = convertColor(neutral, getTarget('oklch')!, 'oklch');
  identity[0] = 1;
  expect(neutral[0]).toBe(0.5);
  expect(
    convertColor([Number.NaN, 0, 0], getTarget('oklab')!, 'oklab')[0],
  ).toBeNaN();
});
test.each(['oklch', 'lch', 'lchuv', 'hsl', 'hsv'])(
  '%s decodes neutral readouts to their original swatches and common plot positions',
  (id) => {
    for (const gray of [0, 0.5, 1]) {
      const input: Vec3 = [gray, gray, gray];
      const coords = convertColor(input, getTarget(id)!, 'srgb');
      const swatch = convertColor(coords, getTarget('srgb')!, id);
      swatch.forEach((v) => expect(v).toBeCloseTo(gray, 6));
      for (const plot of ['xyz-d65', 'oklab', 'lab', 'srgb-linear']) {
        const model = getTarget(plot)!;
        const left = targetPosition(convertColor(input, model, 'srgb'), model);
        const right = targetPosition(convertColor(coords, model, id), model);
        right.forEach((v, i) => expect(v).toBeCloseTo(left[i], 7));
      }
    }
  },
);
test('legacy teaching-stage URLs migrate to a common plot space', () => {
  const state = defaultState();
  state.source = 'srgb-linear';
  state.target = 'stages';
  expect(decodeState(encodeState(state))).toMatchObject({
    plot: 'dwg-intermediate',
    lookSpace: 'dwg-intermediate',
  });
  for (const v of [1, 2]) {
    const restored = decodeState(JSON.stringify({ ...state, v }));
    expect(restored).toMatchObject({ plot: 'oklab', lookSpace: 'srgb' });
    expect(decodeState(encodeState(restored!))).toEqual(restored);
  }
});

describe('Oklab face sections', () => {
  test('a single tangent vertex is preserved while points on the opposite hue ray are excluded', () => {
    const state = defaultState();
    state.density = 2;
    state.slice = 'hue';
    state.sliceHue = 90;
    const lab: Vec3[] = Array.from({ length: 8 }, () => [0.5, 0.2, 0.1]);
    lab[0] = [0.4, 0, 0.3];
    lab[7] = [0.6, 0, -0.4];
    expect(sectionLines(lab, state)).toEqual([
      [
        [0.3, 0.4],
        [0.3, 0.4],
      ],
    ]);
    state.slice = 'lightness';
    state.sliceL = 0.4;
    expect(sectionLines(lab, state)).toEqual([
      [
        [0, 0.3],
        [0, 0.3],
      ],
    ]);
    state.sliceL = 0.39;
    expect(sectionLines(lab, state)).toEqual([]);
  });

  test('coplanar edges of a flattened Look are clipped to the hue half-plane', () => {
    const state = defaultState();
    state.density = 2;
    state.slice = 'hue';
    state.sliceHue = 0;
    const flat: Vec3[] = Array.from({ length: 8 }, (_, i) =>
      i < 4 ? [0.25, -0.2, 0] : [0.75, 0.2, 0],
    );
    const points = sectionLines(flat, state).flat();
    expect(points).toContainEqual([0, 0.5]);
    expect(points).toContainEqual([0.2, 0.75]);
    expect(points.every(([c]) => c >= 0)).toBe(true);
    expect(sectionLines([], state)).toEqual([]);
    const black: Vec3[] = Array.from({ length: 8 }, () => [0, 0, 0]);
    expect(sectionLines(black, state)).toEqual([
      [
        [0, 0],
        [0, 0],
      ],
    ]);
  });
});
test.each(['oklab', 'lab', 'luv'])(
  '%s equal axes preserve 3D distance up to one uniform scale',
  (id) => {
    const model = getTarget(id)!;
    const origin = targetPosition([0, 0, 0], model, true);
    const axes: Vec3[] = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const distances = axes.map((axis) =>
      Math.hypot(
        ...targetPosition(axis, model, true).map((v, i) => v - origin[i]),
      ),
    );
    expect(distances[0]).toBeCloseTo(distances[1], 12);
    expect(distances[1]).toBeCloseTo(distances[2], 12);
  },
);
const nonlinear = parseCube(
  'LUT_3D_SIZE 2\n0 0 0\n0 0 0\n0 0 0\n1 0 0\n0 0 0\n0 0 1\n0 1 0\n1 1 1',
);
describe('tetrahedral interpolation', () => {
  test('clamping one channel on the last face retains both other interpolation axes', () => {
    const lut: CubeLut = { ...nonlinear, min: [-1, 2, 10], max: [1, 6, 20] };
    // The red face of this fixture stores (g, g*b, b) at the four vertices.
    const point: Vec3 = [5, 3, 16];
    expect(applyLut(point, lut, 'tetrahedral')).toEqual([0.25, 0.25, 0.6]);
    expect(applyLut(point, lut, 'trilinear')).toEqual([0.25, 0.15, 0.6]);
  });
  test.each([
    [0.8, 0.5, 0.2],
    [0.8, 0.2, 0.5],
    [0.5, 0.8, 0.2],
    [0.2, 0.8, 0.5],
    [0.5, 0.2, 0.8],
    [0.2, 0.5, 0.8],
  ] as Vec3[])('all tetrahedra for %s', (r, g, b) => {
    const result = applyLut([r, g, b], nonlinear, 'tetrahedral');
    [Math.min(r, g), Math.min(g, b), Math.min(b, r)].forEach((v, i) =>
      expect(result[i]).toBeCloseTo(v, 12),
    );
  });
  test('differs from trilinear on nonlinear cross-channel data and agrees on endpoints', () => {
    expect(applyLut([0.8, 0.5, 0.2], nonlinear, 'tetrahedral')).not.toEqual(
      applyLut([0.8, 0.5, 0.2], nonlinear, 'trilinear'),
    );
    expect(applyLut([1, 1, 1], nonlinear, 'tetrahedral')).toEqual([1, 1, 1]);
    const tied = applyLut([0.5, 0.5, 0.5], nonlinear, 'tetrahedral');
    const neighbor = applyLut([0.5 + 1e-9, 0.5, 0.5], nonlinear, 'tetrahedral');
    neighbor.forEach((v, i) => expect(v).toBeCloseTo(tied[i], 8));
  });
});
test('scientific settings and camera profiles persist, with explicit legacy defaults', () => {
  const state = defaultState();
  state.lutInput = {
    gamut: 'camera-arri4',
    gamma: 'logc4',
    black: 0,
    white: 100,
  };
  expect(decodeState(encodeState(state))).toEqual(state);
  const legacy = JSON.parse(encodeState(state));
  delete legacy.equalAxes;
  delete legacy.flatColors;
  delete legacy.interpolation;
  expect(decodeState(JSON.stringify(legacy))).toMatchObject({
    equalAxes: false,
    flatColors: false,
    interpolation: 'trilinear',
  });
});
test.each(cameraPresets)(
  '$name has a registered gamut and finite gray response',
  ({ gamut, gamma }) => {
    expect(gamuts.some((item) => item.id === gamut)).toBe(true);
    const encoded = encodeCamera(0.18, gamma);
    expect(encoded).toBeGreaterThan(0);
    expect(encoded).toBeLessThan(1);
    // Vendor rounded curves (notably DJI) need not be exact algebraic inverses.
    expect(decodeCamera(encoded, gamma)).toBeCloseTo(0.18, 4);
  },
);
