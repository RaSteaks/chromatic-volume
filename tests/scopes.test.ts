import { describe, expect, it } from 'vitest';
import {
  analyzeScope,
  drawScope,
  scopeSample,
  type ScopeAnalysis,
  type ScopeMode,
} from '../src/figures/scopes';
import type { Vec3 } from '../src/model';
import {
  deltaEITP,
  ictcpToRec2020,
  inICtCpDomain,
  rec2020ToICtCp,
} from '../src/science/ictcp';
import reference from './reference/scopes.json' with { type: 'json' };

function difference(actual: Vec3, expected: number[]) {
  return Math.max(...actual.map((v, i) => Math.abs(v - expected[i])));
}

describe('Absolute BT.2020 display light, PQ ICtCp and ΔEITP', () => {
  it('matches independent Colour vectors in both directions, including black and 10,000 cd/m²', () => {
    for (const [index, row] of reference.itp.entries()) {
      const nits = row.rgbNits as Vec3;
      const actual = rec2020ToICtCp(nits);
      const decoded = ictcpToRec2020(row.ictcp as Vec3);
      expect(inICtCpDomain(nits)).toBe(true);
      expect(difference(actual, row.ictcp)).toBeLessThan(5e-13);
      expect(difference(decoded, row.decoded)).toBeLessThan(1e-8);
      expect(difference(ictcpToRec2020(actual), nits)).toBeLessThan(1e-8);
      const next = reference.itp[(index + 1) % reference.itp.length];
      const delta = deltaEITP(actual, rec2020ToICtCp(next.rgbNits as Vec3));
      expect(Math.abs(delta - row.deltaToNext)).toBeLessThan(5e-10);
    }
  });

  it('applies the BT.2124 half-weight to Ct once and only once', () => {
    const gray: Vec3 = [0.5, 0, 0];
    expect(deltaEITP(gray, gray)).toBe(0);
    expect(deltaEITP(gray, [0.5, 0.01, 0])).toBeCloseTo(3.6, 12);
    expect(deltaEITP(gray, [0.5, 0, 0.01])).toBeCloseTo(7.2, 12);
    expect(deltaEITP([0.51, 0, 0], gray)).toBeCloseTo(7.2, 12);
  });

  it('preserves extended gamut geometry while excluding it from standard ΔEITP', () => {
    const extended: Vec3 = [-200, 40, 15];
    expect(inICtCpDomain(extended)).toBe(false);
    expect(inICtCpDomain([0, 10000.01, 0])).toBe(false);
    expect(inICtCpDomain([0, 0, NaN])).toBe(false);
    const restored = ictcpToRec2020(rec2020ToICtCp(extended));
    expect(difference(restored, extended)).toBeLessThan(1e-9);
  });
});

describe('10-bit 4:4:4 signal analysis', () => {
  for (const matrix of ['bt709', 'bt2020'] as const) {
    it(
      'matches independent ' + matrix + ' signed chroma and integer codes',
      () => {
        for (const row of reference[matrix]) {
          for (const range of ['legal', 'full'] as const) {
            const sample = scopeSample(row.rgb as Vec3, matrix, range);
            expect(difference(sample.ycbcr, row.ycbcr)).toBeLessThan(1e-14);
            expect(sample.rawYcbcrCode).toEqual(row[range]);
          }
        }
      },
    );

    it(
      'uses the Table 9 chroma endpoints for full-amplitude ' +
        matrix +
        ' bars',
      () => {
        const bars: Vec3[] = [
          [0, 0, 1],
          [1, 1, 0],
          [1, 0, 0],
          [0, 1, 1],
        ];
        for (const range of ['legal', 'full'] as const) {
          const codes = bars.map(
            (rgb) => scopeSample(rgb, matrix, range).ycbcrCode,
          );
          const extremes = [codes[0][1], codes[1][1], codes[2][2], codes[3][2]];
          // Cb = −0.5 is a half-code tie at 0.5 in Full range. Table 9
          // explicitly requires code 1, including for BT.2020 yellow.
          expect(extremes).toEqual(
            range === 'full' ? [1023, 1, 1023, 1] : [960, 64, 960, 64],
          );
          expect(scopeSample([0.5, 0.5, 0.5], matrix, range).ycbcrCode).toEqual(
            [range === 'full' ? 512 : 502, 512, 512],
          );
        }
      },
    );
  }

  it('distinguishes nominal RGB excursions, narrow-range headroom and video data limits', () => {
    const levels: Vec3[] = [
      [-0.1, -0.1, -0.1],
      [-0.02, -0.02, -0.02],
      [1.05, 1.05, 1.05],
      [1.1, 1.1, 1.1],
      [1.01, 0, 0],
      [0, 0, 0],
    ];
    const legal = analyzeScope(levels, 3, 2, 'bt709', 'legal');
    expect(legal.outsideCount).toBe(5);
    expect(legal.pixels.map((p) => p.rawYcbcrCode[0])).toEqual([
      -24, 46, 984, 1028, 252, 64,
    ]);
    expect(legal.pixels.map((p) => p.ycbcrCode[0])).toEqual([
      4, 46, 984, 1019, 252, 64,
    ]);
    expect([legal.minCode, legal.maxCode]).toEqual([4, 1019]);
    expect(legal.pixels[4].outside).toBe(true);
    const full = scopeSample([-0.5, 0.5, 1.1], 'bt709', 'full');
    expect(full.rawRgbCode).toEqual([-512, 512, 1125]);
    expect(full.rgbCode).toEqual([0, 512, 1023]);
    expect(full.outside).toBe(true);
  });

  it('rejects mismatched dimensions and non-finite pixels before rendering', () => {
    expect(() => analyzeScope([], 0, 1, 'bt709', 'legal')).toThrow(RangeError);
    expect(() => analyzeScope([[1, 0, 0]], 1, 2, 'bt709', 'legal')).toThrow(
      RangeError,
    );
    expect(() => scopeSample([0, Infinity, 0], 'bt2020', 'full')).toThrow(
      RangeError,
    );
  });
});

// A narrow command recorder for the production painter. No browser or
// global canvas mock. Only the path subset supported by plateSurface is used.
function record(
  image: ScopeAnalysis,
  mode: ScopeMode,
  selected: number | null,
  width = 320,
  height = 210,
) {
  type Point = { x: number; y: number };
  const arcs: Point[] = [],
    targets: Point[] = [],
    dots: Point[] = [];
  const labels = new Map<string, Point>();
  let depth = 0,
    fills = 0;
  const ctx: Partial<CanvasRenderingContext2D> = {
    save() {
      depth++;
    },
    restore() {
      depth--;
    },
    beginPath() {},
    closePath() {},
    clip() {},
    stroke() {},
    fill() {
      fills++;
    },
    fillRect() {},
    setLineDash() {},
    moveTo() {},
    lineTo() {},
    arc(x: number, y: number) {
      arcs.push({ x, y });
    },
    rect(x: number, y: number, w: number, h: number) {
      if (h < height) dots.push({ x: x + w / 2, y: y + h / 2 });
    },
    strokeRect(x: number, y: number, w: number, h: number) {
      targets.push({ x: x + w / 2, y: y + h / 2 });
    },
    fillText(text: string, x: number, y: number) {
      labels.set(text, { x, y });
    },
    measureText(text: string) {
      return { width: text.length * 7 } as TextMetrics;
    },
  };
  drawScope(
    ctx as CanvasRenderingContext2D,
    width,
    height,
    image,
    mode,
    selected,
  );
  expect(depth).toBe(0);
  for (const p of [...arcs, ...labels.values(), ...targets, ...dots]) {
    expect(p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height).toBe(true);
  }
  return { arcs, labels, targets, dots, fills };
}

describe('Scope trace, graticule and selected code agreement', () => {
  const frame = analyzeScope(
    [
      [0, 0, 0],
      [1, 1, 1],
      [1, 0, 0],
      [0, 0, 0.75],
    ],
    2,
    2,
    'bt709',
    'legal',
  );

  it('projects real columns, including the first pixel and a new row', () => {
    const black = record(frame, 'waveform', 0);
    const white = record(frame, 'waveform', 1);
    const red = record(frame, 'waveform', 2);
    expect(black.arcs[0].y).toBe(black.labels.get('64')?.y);
    expect(white.arcs[0].y).toBe(white.labels.get('940')?.y);
    expect(red.arcs[0].x).toBe(black.arcs[0].x);
    expect(white.arcs[0].x).toBeGreaterThan(black.arcs[0].x);
    expect(red.labels.has('x 0   ·   Y′ 250')).toBe(true);
    expect(
      red.dots.some(
        (p) => Math.hypot(p.x - red.arcs[0].x, p.y - red.arcs[0].y) < 0.01,
      ),
    ).toBe(true);
  });

  it('marks the three channel codes in independent parade panes', () => {
    const { arcs, labels } = record(frame, 'parade', 2);
    expect(arcs.map((p) => p.y)).toEqual(
      ['940', '64', '64'].map((v) => labels.get(v)?.y),
    );
    expect(arcs[0].x < arcs[1].x && arcs[1].x < arcs[2].x).toBe(true);
    expect(labels.has('R′  940')).toBe(true);
  });

  it('puts the 75% blue and 100% red samples on the correct signed targets', () => {
    for (const index of [2, 3]) {
      const { targets, arcs, labels } = record(
        frame,
        'vectorscope',
        index,
        960,
        500,
      );
      const center = arcs[0],
        cursor = arcs.at(-1)!;
      expect(targets).toHaveLength(12);
      expect(
        targets.some((p) => Math.hypot(p.x - cursor.x, p.y - cursor.y) < 1e-7),
      ).toBe(true);
      expect(index === 2 ? cursor.x < center.x : cursor.x > center.x).toBe(
        true,
      );
      expect(index === 2 ? cursor.y < center.y : cursor.y > center.y).toBe(
        true,
      );
      if (index === 2) expect(labels.has('Cb 409   Cr 960')).toBe(true);
    }
  });

  it('batches coincident pixels of a 160 × 90 signal and retains the excursion indicator', () => {
    const pixels: Vec3[] = Array.from({ length: 160 * 90 }, () => [1.01, 0, 0]);
    const image = analyzeScope(pixels, 160, 90, 'bt2020', 'legal');
    const scope = record(image, 'parade', null, 960, 500);
    expect(scope.dots).toHaveLength(3 * 160);
    expect(scope.fills).toBeLessThanOrEqual(3);
    expect(scope.labels.has('RGB 越界 14400')).toBe(true);
  });
});
