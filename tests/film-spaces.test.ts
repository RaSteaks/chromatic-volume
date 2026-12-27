import Color from 'colorjs.io';
import { expect, test } from 'vitest';
import {
  decodeRgb,
  decodeTransfer,
  emptyEncoding,
  encodeRgb,
  encodeTransfer,
  encodingReady,
  filmEncodings,
  managedLut,
  type FilmSpaceId,
} from '../src/color-management';
import { parseCube } from '../src/lut';
import { gamutPrimaries } from '../src/figures/chromaticity';
import type { Vec3 } from '../src/model';
import { xyToUvPrime } from '../src/science/spectral';
import { hlgDecode, hlgEotf, hlgInverseEotf } from '../src/science/transfer';
import {
  colorSources,
  convertColor,
  createSourceSamples,
  getTarget,
  plotGuides,
  sourceRange,
  targetPosition,
} from '../src/targets';
import reference from './reference/film-spaces.json';

const xyz = getTarget('xyz-d65')!;
const identity = parseCube(
  'LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1',
);
const extendedIdentity = parseCube(
  'LUT_3D_SIZE 2\nLUT_3D_INPUT_RANGE 0 2\n0 0 0\n2 0 0\n0 2 0\n2 2 0\n0 0 2\n2 0 2\n0 2 2\n2 2 2',
);
const contract = (id: FilmSpaceId) => ({
  ...emptyEncoding(),
  ...filmEncodings[id],
});
function close(actual: number[], expected: number[], tolerance = 1e-9) {
  expect(actual).toHaveLength(3);
  for (let i = 0; i < 3; i++)
    expect(
      Math.abs(actual[i] - expected[i]),
      `channel ${i}: ${actual} vs ${expected}`,
    ).toBeLessThan(tolerance);
}

const sceneIds = Object.keys(
  reference.scene,
) as (keyof typeof reference.scene)[];
test.each(sceneIds)(
  '%s matches Colour through both named and LUT encodings',
  (id) => {
    const encoding = contract(id);
    const target = getTarget(id)!;
    expect(colorSources).toContain(target);
    expect(encodingReady(encoding)).toBe(true);
    reference.scene[id].forEach((sample, i) => {
      const linear = reference.sceneLight[i] as Vec3;
      const rgb = sample.rgb as Vec3;
      const expected = sample.xyz as Vec3;
      close(convertColor(linear, target, encoding.gamut), rgb);
      close(convertColor(rgb, xyz, id), expected);
      close(convertColor(expected, target, 'xyz-d65'), rgb);
      close(decodeRgb(rgb, encoding), expected);
      close(encodeRgb(expected, encoding), rgb);
      if (rgb.every((c) => c >= 0 && c <= 1)) {
        const lut = managedLut(expected, identity, encoding, encoding, 1);
        expect(lut.clipped).toBe(false);
        close(lut.input, rgb);
        close(lut.output, rgb);
        close(lut.xyz, expected);
      }
    });
  },
);

test.each(sceneIds)(
  '%s uses a uniform native code lattice with exact bounds',
  (id) => {
    const target = getTarget(id)!;
    const points = createSourceSamples(3, id);
    const [low, high] = sourceRange(id);
    const [black, white] = reference.scene[id];
    expect(points).toHaveLength(27);
    close(points[0], black.rgb);
    close(points[26], white.rgb);
    expect(points[0]).toEqual([low, low, low]);
    expect(points[26]).toEqual([high, high, high]);
    close(
      points[13],
      black.rgb.map((v, i) => (white.rgb[i] + v) / 2),
    );
    const guides = plotGuides(target, true);
    expect(guides.originLabel).toBe('0');
    expect(guides.origin).toEqual([-0.5, -0.5, -0.5]);
    expect(guides.ends[0]).toEqual([0.5, -0.5, -0.5]);
    expect(targetPosition([0, 0.5, 1], target)).toEqual([-0.5, 0, 0.5]);
  },
);

test('ACEScct preserves signed shadows and floating point highlights', () => {
  expect(encodeTransfer(-0.01, 'acescct')).toBeLessThan(0);
  expect(
    decodeTransfer(encodeTransfer(100000, 'acescct'), 'acescct'),
  ).toBeCloseTo(100000, 7);
  expect(encodeTransfer(0.0078125, 'acescct')).toBeCloseTo(
    0.155251141552511,
    14,
  );
  expect(Color.Space.get('acescct').white).toEqual(
    Color.Space.get('aces2065-1').white,
  );
  for (const id of ['acescct', 'aces2065-1', 'dwg-intermediate'])
    expect(Color.Space.get(id).inGamut([-0.04, 0.18, 1.2])).toBe(true);
  expect(Color.Space.get('rec2100-pq').inGamut([-0.04, 0.18, 1.2])).toBe(false);
});

test('BT.2100 named spaces and LUTs match Colour and the OCIO display transforms', () => {
  for (const patch of reference.display) {
    for (const id of ['rec2100-pq', 'rec2100-hlg'] as const) {
      const encoding = contract(id);
      const expected = id === 'rec2100-pq' ? patch.pq : patch.hlg;
      const ocio = id === 'rec2100-pq' ? patch.ocioPq : patch.ocioHlg;
      if (!expected || !ocio) continue;
      const input = patch.xyz as Vec3;
      const result = convertColor(input, getTarget(id)!, 'xyz-d65');
      expect(encodingReady(encoding)).toBe(true);
      close(result, expected);
      // OCIO's float32 XYZ matrix loses precision in the dim channel of the
      // saturated [1, 20, 990] patch. Keep the tighter Colour check above.
      close(result, ocio, 2e-6);
      close(encodeRgb(input, encoding), expected);
      close(decodeRgb(expected as Vec3, encoding), input);
      close(convertColor(expected as Vec3, xyz, id), input);
      // HLG's inverse OOTF can take a saturated display channel beyond
      // code 1 even when all three display components are below 1000 nits.
      const unit = managedLut(input, identity, encoding, encoding, 1);
      expect(unit.clipped).toBe(expected.some((v) => v > 1));
      close(
        unit.output,
        expected.map((v) => Math.min(1, v)),
      );
      const extended = managedLut(
        input,
        extendedIdentity,
        encoding,
        encoding,
        1,
      );
      expect(extended.clipped).toBe(false);
      close(extended.xyz, input);
    }
    const ictcp = convertColor(
      patch.xyz as Vec3,
      getTarget('ictcp-pq')!,
      'xyz-d65',
    );
    close(ictcp, patch.ictcp);
    close(convertColor(patch.ictcp as Vec3, xyz, 'ictcp-pq'), patch.xyz);
  }
});

test.each([1000, 4000, 10000] as const)(
  'PQ sample peak at %i cd/m²',
  (peak) => {
    const patch = reference.display.find((p) =>
      p.nits.every((value) => value === peak),
    )!;
    const points = createSourceSamples(3, 'rec2100-pq', peak);
    expect(points[0]).toEqual([0, 0, 0]);
    close(points[26], patch.pq);
    close(
      points[13],
      patch.pq.map((v) => v / 2),
    );
    close(convertColor(points[26], xyz, 'rec2100-pq'), patch.xyz);
    expect(sourceRange('rec2100-hlg', peak)).toEqual([0, 1]);
  },
);

test('HLG uses scene luminance for the OOTF, including the extended peak formula', () => {
  for (const patch of reference.hlg) {
    close(hlgEotf(patch.signal as Vec3, patch.peak), patch.nits, 1e-8);
    close(hlgInverseEotf(patch.nits as Vec3, patch.peak), patch.signal);
  }
  expect(hlgDecode(0.5)).toBeCloseTo(1 / 12, 14);
  expect(sourceRange('rec2100-pq')).toEqual(sourceRange('rec2100-pq', 1000));
  expect(encodeTransfer(1, 'hlg')).toBeCloseTo(0.74987736463217, 12);
  expect(encodeTransfer(1, 'pq')).toBeCloseTo(0.58068888104161, 12);
  expect(decodeTransfer(0.75, 'hlg')).toBeCloseTo(203.15214594 / 203, 8);
});

test('HLG cannot be evaluated with the wrong luminance coefficients', () => {
  const wrong = { ...contract('rec2100-hlg'), gamut: 'acescg' };
  expect(encodingReady(wrong)).toBe(false);
  expect(() => decodeRgb([0.8, 0.2, 0.7], wrong)).toThrow(/Rec\.2020/);
  expect(() => encodeRgb([0.35, 0.44, 0.3], wrong)).toThrow(/Rec\.2020/);
});

test('CAM16-UCS coordinates and their inverse use the declared viewing conditions', () => {
  for (const patch of reference.cam16) {
    close(
      convertColor(patch.xyz as Vec3, getTarget('cam16-ucs')!, 'xyz-d65'),
      patch.ucs,
    );
    close(convertColor(patch.ucs as Vec3, xyz, 'cam16-ucs'), patch.xyz);
  }
  expect(plotGuides(getTarget('cam16-ucs')!, true).labels).toEqual([
    'a′ 50',
    'J′ 100',
    'b′ 50',
  ]);
  expect(plotGuides(getTarget('ictcp-pq')!, true).labels).toEqual([
    'Cₜ 0.5',
    'I 1',
    'Cₚ 0.5',
  ]);
});

test('CAM16-UCS signed geometry round-trips AP0 colours outside the physical model', () => {
  const cam = getTarget('cam16-ucs')!;
  const ap0 = getTarget('aces2065-1')!;
  // Goldens for XYZ come from Colour. Negative J′ is only an extension for
  // showing the AP0 lattice, so no appearance prediction is asserted there.
  const anchor = reference.scene['aces2065-1'].find(
    ({ rgb }) => rgb[0] === 0 && rgb[1] === 0.125 && rgb[2] === 1,
  )!;
  const signed = convertColor(anchor.rgb as Vec3, cam, ap0.id);
  expect(signed[0]).toBeLessThan(0);
  close(convertColor(signed, xyz, cam.id), anchor.xyz);
  for (const rgb of createSourceSamples(9, ap0.id)) {
    const plotted = convertColor(rgb, cam, ap0.id);
    close(convertColor(plotted, ap0, cam.id), rgb);
  }
});

test('chromaticity comparisons keep one native triangle and white per primary set', () => {
  const triangles = gamutPrimaries.map((g) =>
    g.xy
      .flat()
      .map((value) => value.toFixed(6))
      .join(','),
  );
  expect(new Set(triangles).size).toBe(gamutPrimaries.length);
  // Slider indices are public controls. Their original positions stay valid
  // independently of the order of the camera-oriented drop-down menus.
  expect(gamutPrimaries.every((g, index) => g.cycle === index)).toBe(true);
  expect(gamutPrimaries[0].name).toBe('BT.709');
  expect(gamutPrimaries[1].name).toBe('P3-D65');
  expect(gamutPrimaries[3].name).toBe('BT.2020');
  expect(gamutPrimaries[8].id).toBe('dwg-linear');
  const byId = new Map(gamutPrimaries.map((g) => [g.id, g]));
  for (const { gamut } of Object.values(filmEncodings))
    expect(byId.has(gamut)).toBe(true);
  const ap0 = byId.get('aces2065-1')!;
  expect(ap0.white[0]).toBeCloseTo(0.32168, 12);
  expect(ap0.white[1]).toBeCloseTo(0.33767, 12);
  expect(ap0.white).toEqual(byId.get('acescg')!.white);
  expect(ap0.xy[2][1]).toBeCloseTo(-0.077, 12);
  const green = xyToUvPrime(ap0.xy[1]);
  expect(green[0]).toBeCloseTo(0, 12);
  expect(green[1]).toBeCloseTo(0.6, 12);
});
