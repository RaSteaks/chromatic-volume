import Color from 'colorjs.io';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import '../src/targets';
import reference from './reference/figures.json' with { type: 'json' };
import tm30 from '../src/data/tm30.json' with { type: 'json' };
import { fitCameraSensitivity, tm30Vectors } from '../src/figures/spectrum';
import { gamutPrimaries } from '../src/figures/chromaticity';
import { curveTrace, toneCurves, transferCurves } from '../src/figures/curves';
import type { Vec3 } from '../src/model';
import { simulateBayer } from '../src/science/bayer';
import {
  compareGamuts,
  outsideVisibleStimulus,
  visibleRegion,
  locus,
  type XY,
} from '../src/science/chromaticity';
import { gamutCompress, RGC } from '../src/science/gamut-compress';
import { D65, D65_XY, xyzToXy } from '../src/science/linear';
import { codeValue } from '../src/figures/plot';
import {
  blackbodyXy,
  blackbodyPeakNm,
  blackbodySpd,
  chromaticityDistance,
  CAMERAS,
  CMF,
  OBSERVER_1931,
  cctDuv,
  daylightXy,
  D65_SPD,
  A_SPD,
  emissionToXYZ,
  isotherm,
  macAdamLimit,
  metamericPair,
  optimalColourRings,
  pulseXYZ,
  reflectanceToXYZ,
  WAVELENGTHS,
  uvToXy,
  xyToUv,
  xyToUvPrime,
} from '../src/science/spectral';
import { aces2, aces2OutputFromAP0, aces2Srgb } from '../src/science/aces2';
import aces2Reference from './reference/aces2.json' with { type: 'json' };
import { agx, hable, reinhard } from '../src/science/tonemap';
import {
  davinciDecode,
  davinciEncode,
  hlgEncode,
  HLG_REFERENCE_WHITE,
  pqDecode,
  pqEncode,
} from '../src/science/transfer';
import { xyzToZcam, zcamToXyz, ZCAM_VIEWING } from '../src/science/zcam';
import { DWG_TO_XYZ } from '../src/spaces';
import { encodeCamera } from '../src/camera-transfers';
import { encodeTransfer } from '../src/color-management';

const xyz = reference.xyz as Vec3[];
function close(actual: number, expected: number, tolerance: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

describe('ZCAM against Colour Science 0.4.4', () => {
  it('distinguishes unphysical chromaticities from black and bright spectral mixtures', () => {
    expect(outsideVisibleStimulus([0, 0, 0])).toBe(false);
    expect(outsideVisibleStimulus([0.4, 0.01, 0.59])).toBe(true);
    expect(outsideVisibleStimulus([0.1, -0.01, 1])).toBe(true);
    // Equal chromaticity weights of the rounded BT.2020 red and blue primaries.
    for (const scale of [0.001, 1, 100]) {
      expect(
        outsideVisibleStimulus([0.4195 * scale, 0.169 * scale, 0.4115 * scale]),
      ).toBe(false);
    }
  });
  it('matches J, C and h for 33 sRGB colours at a 203 cd/m² white', () => {
    xyz.forEach((value, i) => {
      const [J, C, h] = xyzToZcam(value);
      close(J, reference.zcam.J[i], 1e-6);
      close(C, reference.zcam.C[i], 1e-6);
      if (reference.zcam.C[i] > 1e-4) {
        const difference = Math.abs(h - reference.zcam.h[i]) % 360;
        expect(Math.min(difference, 360 - difference)).toBeLessThan(1e-6);
      }
    });
  });
  it('inverts back to XYZ', () => {
    xyz.forEach((value) => {
      const back = zcamToXyz(xyzToZcam(value));
      back.forEach((v, axis) => close(v, value[axis], 1e-7));
    });
  });
  it('updates both directions when a D65 viewing object changes in place', () => {
    const viewing = { ...ZCAM_VIEWING, surround: { ...ZCAM_VIEWING.surround } };
    const input: Vec3 = [0.3, 0.2, 0.1];
    for (const entry of reference.zcam.viewings) {
      viewing.whiteLuminance = entry.whiteLuminance;
      viewing.adaptingLuminance = entry.adaptingLuminance;
      viewing.backgroundLuminance = entry.backgroundLuminance;
      Object.assign(viewing.surround, entry.surround);
      xyzToZcam(input, viewing).forEach((v, i) =>
        close(v, entry.expected[i], 1e-8),
      );
      zcamToXyz(entry.expected as Vec3, viewing).forEach((v, i) =>
        close(v, input[i], 1e-10),
      );
    }
  });
});

it('anchors TM-30 arrows at the mean CES hue and uses bin centres for local shift metrics', () => {
  for (const source of tm30.sources) {
    expect(source.counts.reduce((a, b) => a + b, 0)).toBe(99);
    tm30Vectors(source).forEach(({ base: [x, y], test }, j) => {
      close(Math.hypot(x, y), 1, 1e-12);
      const degrees = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
      close(degrees, source.referenceHue[j], 1e-10);
      const dx = test[0] - x,
        dy = test[1] - y;
      // Rcs is stored to 0.001 percentage points and Rhs to 0.0001.
      const centre = ((j + 0.5) * Math.PI) / 8;
      close(
        100 * (dx * Math.cos(centre) + dy * Math.sin(centre)),
        source.rcs[j],
        0.0006,
      );
      close(
        dy * Math.cos(centre) - dx * Math.sin(centre),
        source.rhs[j],
        0.00006,
      );
    });
    for (const spd of [source.spd, source.referenceSpd]) {
      const yFlat = CMF.y.reduce((a, b) => a + b, 0);
      close(emissionToXYZ(spd)[1] / yFlat, 1, 5e-8);
    }
  }
  // Independent evaluation of TM-30 §4.5 using HP1's five reference CES in h13.
  const hp1 = tm30.sources.find((s) => s.id === 'HP1')!;
  expect(hp1.counts[12]).toBe(5);
  close(hp1.referenceHue[12], 287.0293973, 1e-6);
  const arrow = tm30Vectors(hp1)[12];
  close(arrow.test[0], 0.10957549, 1e-6);
  close(arrow.test[1], -1.09604271, 1e-6);
});

it('matches NumPy camera matrices, fitted CMFs and residuals on both sampling grids', () => {
  for (const expected of reference.cameraFits) {
    const fit = fitCameraSensitivity(CAMERAS[expected.name], expected.common);
    fit.matrix.forEach((row, i) =>
      row.forEach((value, j) => close(value, expected.matrix[i][j], 1e-9)),
    );
    const green = fit.fitted.find((p) => p.nm === 550)!;
    green.value.forEach((v, i) => close(v, expected.at550[i], 1e-9));
    close(fit.residual, expected.rms, 1e-9);
  }
});

it('fits the published camera samples and uses the same wavelengths for comparisons', () => {
  const sigma = CAMERAS['Sigma SDMerill (NPL)'];
  expect(sigma.step).toBe(10);
  expect(Math.min(...sigma.r)).toBeGreaterThan(0);
  const fit = fitCameraSensitivity(sigma, false);
  expect(fit.fitted.map((p) => p.nm)).toEqual(
    Array.from({ length: 29 }, (_, i) => 400 + i * 10),
  );
  // Independent NumPy least-squares solution on the unrounded NPL measurements.
  close(fit.residual, 0.3614248058614, 5e-7);
  for (const camera of Object.values(CAMERAS)) {
    expect(fitCameraSensitivity(camera, true).fitted.map((p) => p.nm)).toEqual(
      fit.fitted.map((p) => p.nm),
    );
  }
  close(
    fitCameraSensitivity(CAMERAS['Nikon 5100 (NPL)'], true).residual,
    0.2969104,
    1e-6,
  );
});

it('maps the zero and full reflectors to black and the adopted display white', () => {
  for (const Y of [0, 1]) {
    for (const vertex of macAdamLimit(Y))
      vertex.forEach((v, i) => close(v, Y * D65[i], 1e-10));
  }
});

describe('perceptual and cone spaces', () => {
  it('IPT and HPE LMS match Colour Science', () => {
    xyz.forEach((value, i) => {
      new Color('xyz-d65', value)
        .to('ipt')
        .coords.forEach((v, axis) =>
          close(v ?? 0, reference.ipt[i][axis], 1e-12),
        );
      new Color('xyz-d65', value)
        .to('lms-hpe')
        .coords.forEach((v, axis) =>
          close(v ?? 0, reference.lms[i][axis], 1e-12),
        );
    });
  });
  it('Color.js Jzazbz agrees with Colour Science at a 203 cd/m² white', () => {
    xyz.forEach((value, i) => {
      new Color('xyz-d65', value)
        .to('jzazbz')
        .coords.forEach((v, axis) =>
          close(v ?? 0, reference.jzazbz[i][axis], 1e-6),
        );
    });
  });
  it('BT.709 Y′ uses the OETF code domain in both directions', () => {
    const gray = new Color('rec709', [0.5, 0.5, 0.5]);
    expect(gray.to('ycbcr709').coords).toEqual([0.5, 0, 0]);
    expect(new Color('ycbcr709', [0.5, 0, 0]).to('rec709').coords).toEqual([
      0.5, 0.5, 0.5,
    ]);
    close(
      new Color('rec709', [0.5, 0.25, 0.75]).to('ycbcr709').coords[0]!,
      0.33925,
      1e-12,
    );
    close(
      new Color('srgb', [0.5, 0.5, 0.5]).to('ycbcr709').coords[0]!,
      0.4501885294,
      1e-10,
    );
  });
  it('Y′CbCr, hexcone and bicone round-trip and place primaries on vertices', () => {
    for (const id of ['ycbcr709', 'hsv-hexcone', 'hsl-bicone']) {
      for (const rgb of reference.srgb as Vec3[]) {
        const there = new Color('srgb', rgb).to(id);
        const back = there.to('srgb').coords;
        back.forEach((v, axis) => close(v ?? 0, rgb[axis], 1e-12));
      }
    }
    const red = new Color('srgb', [1, 0, 0]).to('ycbcr709').coords;
    expect(red[0]).toBeCloseTo(0.2126, 12);
    expect(red[2]).toBeCloseTo(0.5, 12);
    expect(new Color('srgb', [1, 1, 0]).to('hsv-hexcone').coords).toEqual([
      60, 1, 1,
    ]);
    expect(new Color('srgb', [0, 0, 1]).to('hsl-bicone').coords).toEqual([
      240, 1, 0.5,
    ]);
  });
});

describe('gamuts and transfer functions', () => {
  it('DaVinci Wide Gamut matrix and Intermediate curve', () => {
    DWG_TO_XYZ.forEach((row, r) =>
      row.forEach((v, c) => close(v, reference.dwg.toXYZ[r][c], 1e-12)),
    );
    reference.dwg.linear.forEach((v, i) =>
      close(davinciEncode(v), reference.dwg.diEncode[i], 1e-12),
    );
    reference.dwg.signal.forEach((v, i) =>
      close(davinciDecode(v), reference.dwg.diDecode[i], 1e-10),
    );
  });
  it('PQ, HLG, LogC4 and S-Log3', () => {
    reference.pq.nits.forEach((v, i) => {
      close(pqEncode(v), reference.pq.signal[i], 1e-12);
      close(pqDecode(reference.pq.signal[i]), v, 1e-8);
    });
    expect(pqDecode(0)).toBe(0);
    expect(pqDecode(1)).toBe(10000);
    reference.hlg.linear.forEach((v, i) =>
      close(hlgEncode(v), reference.hlg.signal[i], 1e-12),
    );
    expect(hlgEncode(HLG_REFERENCE_WHITE)).toBeCloseTo(0.75, 12);
    reference.dwg.linear.forEach((v, i) => {
      close(encodeCamera(v, 'logc4'), reference.logc4[i], 1e-9);
      close(encodeCamera(v, 'slog3'), reference.slog3[i], 1e-9);
    });
  });
});

describe('native primary triangles', () => {
  it('does not accept negative Z as a rounded spectral primary', () => {
    // Sample #1587 on the 13³ ProPhoto grid after D50 → D65 adaptation.
    const stimulus: Vec3 = [
      0.47350527683653426, 0.3077791640645512, -0.0003418732866285225,
    ];
    expect(outsideVisibleStimulus(stimulus)).toBe(true);
    expect(visibleRegion(xyzToXy(stimulus))).toBe('outside');
    expect(visibleRegion([0.708, 0.292])).toBe('boundary');
    expect(visibleRegion(D65_XY)).toBe('inside');
    for (const point of locus) expect(visibleRegion(point)).not.toBe('outside');
  });
  it('agrees with independent Qhull intersections in both planes for every ordered pair', () => {
    const points = new Map(gamutPrimaries.map((g) => [g.id, g.xy]));
    expect(reference.gamutComparisons).toHaveLength(points.size ** 2);
    for (const pair of reference.gamutComparisons) {
      const a = points.get(pair.selected)!;
      const b = points.get(pair.reference)!;
      const xy = compareGamuts(a, b);
      const uv = compareGamuts(a.map(xyToUvPrime), b.map(xyToUvPrime));
      close(xy.ratio, pair.xy[0], 1e-9);
      close(xy.coverage, pair.xy[1], 1e-9);
      close(uv.ratio, pair.uv[0], 1e-9);
      close(uv.coverage, pair.uv[1], 1e-9);
    }
  });

  it('uses oriented edges, counts a shared edge as zero and retains partial intersections', () => {
    const triangle: XY[] = [
      [0, 0],
      [1, 0],
      [0, 1],
    ];
    const reversed = triangle.slice().reverse();
    expect(
      compareGamuts(
        [
          [0, 0],
          [1, 0],
          [1, -1],
        ],
        reversed,
      ),
    ).toEqual({ ratio: 1, coverage: 0 });
    expect(
      compareGamuts(
        [
          [0.5, 0],
          [1.5, 0],
          [0.5, 1],
        ],
        reversed,
      ),
    ).toEqual({ ratio: 1, coverage: 0.25 });
  });
});

describe('spectral colorimetry', () => {
  it('matches all CIE 1931 source rows, their xy locus and the 5 nm integration subset', () => {
    const source = readFileSync(
      'scripts/data/cie/CIE_xyz_1931_2deg.csv',
      'utf8',
    )
      .trim()
      .split(/\r?\n/);
    expect(source).toHaveLength(471);
    for (const line of source) {
      const [nm, x, y, z] = line.split(',').map(Number);
      const row = nm - OBSERVER_1931.start;
      expect(OBSERVER_1931.xyz[row]).toEqual([x, y, z]);
      expect(locus[row]).toEqual(xyzToXy([x, y, z]));
      const i = WAVELENGTHS.indexOf(nm);
      if (i >= 0) expect([CMF.x[i], CMF.y[i], CMF.z[i]]).toEqual([x, y, z]);
    }
  });
  it('matches independent Planck peaks, normalized probe values and distances to nominal D65', () => {
    for (const probe of reference.blackbody.probes) {
      const spd = blackbodySpd(probe.kelvin);
      expect(spd[WAVELENGTHS.indexOf(560)]).toBe(1);
      close(spd[WAVELENGTHS.indexOf(610)], probe.s610, 1e-12);
      close(blackbodyPeakNm(probe.kelvin), probe.peakNm, 0.0001);
      close(
        chromaticityDistance(blackbodyXy(probe.kelvin), D65_XY),
        probe.distanceD65,
        1e-9,
      );
    }
  });
  it('D65 SPD integrates to the D65 chromaticity', () => {
    const xy = xyzToXy(emissionToXYZ(D65_SPD));
    close(xy[0], reference.d65xy[0], 1e-9);
    close(xy[1], reference.d65xy[1], 1e-9);
  });
  it('Planckian and daylight loci', () => {
    reference.blackbody.temperatures.forEach((t, i) => {
      const [x, y] = blackbodyXy(t);
      close(x, reference.blackbody.xy[i][0], 1e-9);
      close(y, reference.blackbody.xy[i][1], 1e-9);
    });
    reference.daylight.temperatures.forEach((t, i) => {
      const [x, y] = daylightXy(t);
      close(x, reference.daylight.xy[i][0], 1e-9);
      close(y, reference.daylight.xy[i][1], 1e-9);
    });
  });
  it('isotherms are perpendicular to the Planckian locus in uv', () => {
    const [a, b] = isotherm(4000, 0.02).map(xyToUv);
    const [p, q] = [3990, 4010].map((t) => xyToUv(blackbodyXy(t)));
    const dot = (b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1]);
    expect(Math.abs(dot)).toBeLessThan(1e-6);
  });
  it('optimal colours match Colour Science pulse waves under E', () => {
    for (const pulse of reference.optimal) {
      pulseXYZ(pulse.start, pulse.end).forEach((v, axis) =>
        close(v, pulse.xyz[axis], 1e-9),
      );
    }
    const rings = optimalColourRings();
    expect(rings).toHaveLength(9);
    expect(rings[0]).toHaveLength(WAVELENGTHS.length);
    // Each MacAdam limit lies near its CIELAB lightness slice (Bradford E → D65
    // changes Y only slightly).
    rings.forEach((ring, k) => {
      const Y = ((10 * (k + 1) + 16) / 116) ** 3;
      for (const point of ring)
        expect(Math.abs(point[1] - Y)).toBeLessThan(0.03);
    });
    // Every ring point is a physically realisable reflectance: 0 ≤ Y ≤ 1.
    for (const ring of rings)
      for (const point of ring) {
        expect(point[1]).toBeGreaterThanOrEqual(-1e-12);
        expect(point[1]).toBeLessThanOrEqual(1 + 1e-12);
      }
  });
  it('the metameric pair matches under D65 but not under illuminant A', () => {
    const { first, second } = metamericPair();
    for (const spectrum of [first, second])
      for (const value of spectrum) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    const d65 = [first, second].map((s) => reflectanceToXYZ(s, D65_SPD));
    d65[0].forEach((v, axis) => close(v, d65[1][axis], 1e-12));
    const a = [first, second].map((s) => reflectanceToXYZ(s, A_SPD));
    expect(
      Math.max(...a[0].map((v, axis) => Math.abs(v - a[1][axis]))),
    ).toBeGreaterThan(0.005);
  });
});

describe('ACES 2.0 Output Transform against OpenColorIO 2.6', () => {
  // Compare the double-precision display transform to OCIO's float32 output.
  const srgb = (linear: Vec3) =>
    linear.map((v) => encodeTransfer(v, 'srgb')) as Vec3;
  const expectCode = (input: Vec3, expected: number[]) => {
    // Keep the original linear-output comparison as well as the monitor
    // encoding that the ACES figure actually plots.
    srgb(aces2(input)).forEach((v, axis) => close(v, expected[axis], 2e-5));
    aces2Srgb(input).forEach((v, axis) => close(v, expected[axis], 2e-5));
  };
  it('matches the 9³ tone-mapping lattice in sRGB code values', () => {
    const { n, ev, grey, srgb: expected } = aces2Reference.lattice;
    const level = (i: number) => grey * 2 ** (-ev + (2 * ev * i) / (n - 1));
    expect(expected).toHaveLength(n ** 3);
    for (let b = 0; b < n; b++)
      for (let g = 0; g < n; g++)
        for (let r = 0; r < n; r++)
          expectCode(
            [level(r), level(g), level(b)],
            expected[r + g * n + b * n * n],
          );
  });
  it('matches the neutral ramp and colours outside Rec.709', () => {
    aces2Reference.neutral.ev.forEach((ev, i) => {
      const x = 0.18 * 2 ** ev;
      expectCode([x, x, x], aces2Reference.neutral.srgb[i]);
    });
    for (const { input, srgb: expected } of aces2Reference.extremes)
      expectCode(input as Vec3, expected);
  });
  it('resolves the ACES display toe independently of the CSS sRGB knee', () => {
    const ramp = aces2Reference.neutral;
    for (const ev of [-6, -5, -4, -3.5, -3.25, -3]) {
      const x = 0.18 * 2 ** ev;
      const expected = ramp.srgb[ramp.ev.indexOf(ev)];
      aces2Srgb([x, x, x]).forEach((v, i) => close(v, expected[i], 2e-7));
    }
    close(encodeTransfer(0.003, 'srgb'), 0.03876, 1e-14);
  });
  it('matches continuous exposures between lattice nodes, including the bright yellow corner', () => {
    for (const entry of aces2Reference.offGrid.cases)
      expectCode(entry.input as Vec3, entry.srgb);
  });
  it('matches the complete display transform for saturated blue and extended input regressions', () => {
    for (const sample of aces2Reference.stress) {
      aces2Srgb(sample.input as Vec3).forEach((v, i) =>
        close(v, sample.srgb[i], 2e-5),
      );
    }
  });
  it('maps scene grey to 10 cd/m² and reaches 100 cd/m² at r_hit = 128', () => {
    // Neutral input stays neutral through the JMh round trip.
    const grey = aces2([0.18, 0.18, 0.18]);
    grey.forEach((v) => close(v, grey[0], 1e-12));
    close(grey[0], 0.1, 1e-5);
    close(aces2([92.16, 92.16, 92.16])[0], 0.9967, 1e-4);
    aces2([128, 128, 128]).forEach((v) => close(v, 1, 1e-12));
    // ACES white maps to the display's D65 white before clamping.
    const white = aces2OutputFromAP0([1000, 1000, 1000]);
    white.forEach((v) => close(v, white[0], 1e-9));
  });
  it.each<Vec3>([
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 1, 0],
    [0, 1, 1],
    [1, 0, 1],
  ])(
    'converges to display white for increasing [%s, %s, %s] exposure',
    (r, g, b) => {
      aces2([r * 10000, g * 10000, b * 10000]).forEach((v) =>
        close(v, 1, 1e-12),
      );
    },
  );
  it('keeps the tracked highlight red at its Oklab hue, unlike a per-channel curve', () => {
    const red: Vec3 = [0.18 * 2 ** (-6.5 + 13 * 0.9), 0.18, 0.18];
    const hue = (linear: Vec3) =>
      new Color('srgb-linear', linear).to('oklch').coords[2] ?? NaN;
    for (const k of [1, 4, 16]) {
      const scene = red.map((v) => v * k) as Vec3;
      expect(Math.abs(hue(aces2(scene)) - hue(scene))).toBeLessThan(1);
    }
    // Tracked highlight blue still leans toward violet in Oklab terms.
    const blue: Vec3 = [0.18, 0.18, 0.18 * 2 ** (-6.5 + 13 * 0.95)];
    expect(hue(aces2(blue)) - hue(blue)).toBeGreaterThan(5);
  });
});

describe('transforms', () => {
  it.each([
    [0.001, 0.00010572854037691071],
    [0.01, 0.0059946587915415215],
    [0.18, 0.21446743070720625],
  ])(
    'AgX returns linear display light for scene grey %s',
    (scene, expected) => {
      // Fixed regression values for the minimal fit, including its 2.2 EOTF.
      // These are not reference values for Blender's full AgX implementation.
      // The published approximate inset does not preserve exact RGB neutrality;
      // these fixtures record R rather than assuming all channels are identical.
      close(agx([scene, scene, scene])[0], expected, 1e-12);
    },
  );
  it('AgX dark grey can be encoded by the standard sRGB display path', () => {
    const display = new Color('srgb-linear', agx([0.01, 0.01, 0.01])).to(
      'srgb',
    );
    close(display.coords[0] ?? 0, 0.07011834416470161, 1e-12);
    expect(agx([0, 0, 0])).toEqual([0, 0, 0]);
  });
  it('RGC preserves the zone of trust and maps the limit to the gamut boundary', () => {
    expect(gamutCompress([0.5, 0.4, 0.3])).toEqual([0.5, 0.4, 0.3]);
    const r = 1 - RGC.limit[0];
    const compressed = gamutCompress([r, 1, 1]);
    close(compressed[0], 0, 1e-12);
    expect(gamutCompress([-0.3, 0.6, 0.9])[0]).toBeGreaterThan(-0.3);
  });
  it.each<Vec3>([
    [0, 0, 0],
    [-1, 0, 0],
    [0, -1, -2],
    [-2, -1, 0],
  ])('RGC reconstructs zero when max(%s, %s, %s) is zero', (r, g, b) => {
    expect(gamutCompress([r, g, b])).toEqual([0, 0, 0]);
  });
  it('RGC keeps near-zero positive and negative maxima continuous at zero', () => {
    for (const a of [-1e-9, 1e-9]) {
      for (const value of gamutCompress([a, -1, -2])) {
        expect(Number.isFinite(value)).toBe(true);
        // For negative A, reconstruction includes both A and -distance·|A|.
        close(value, 0, 3e-9);
      }
    }
    expect(gamutCompress([-1, -1, -1])).toEqual([-1, -1, -1]);
  });
  it('neutral tone curves stay bounded and the ACES neutral ramp is monotonic', () => {
    let last = -1;
    for (let ev = -10; ev <= 8; ev += 0.25) {
      const x = 0.18 * 2 ** ev;
      const values = [
        reinhard(x),
        hable(x),
        aces2([x, x, x])[0],
        agx([x, x, x])[0],
      ];
      for (const v of values) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(values[2]).toBeGreaterThanOrEqual(last - 1e-12);
      last = values[2];
    }
    close(hable(11.2 / 2), 1, 1e-12);
  });
});

describe('Bayer sampling and reconstruction', () => {
  it('interpolates a black/white edge in linear light before sRGB display', () => {
    const source: Vec3[][] = Array.from({ length: 3 }, () => [
      [0, 0, 0],
      [0, 0, 0],
      [1, 1, 1],
    ]);
    const result = simulateBayer(source);
    // At the centre B site: two of four R neighbours and one of four G
    // neighbours are white. Linear 1/2 and 1/4 have these sRGB code values.
    close(result.rebuilt[1][1][0], 0.7353569830524495, 1e-12);
    close(result.rebuilt[1][1][1], 0.5370987304831942, 1e-12);
    expect(result.rebuilt[1][1][2]).toBe(0);
    expect(result.error[1][1]).toEqual([1, 1, 0]);
  });
  it('preserves measured channels and reconstructs flat colour at borders', () => {
    const source: Vec3[][] = Array.from({ length: 2 }, () => [
      [0.2, 0.4, 0.8],
      [0.2, 0.4, 0.8],
    ]);
    const result = simulateBayer(source);
    for (const row of result.rebuilt)
      for (const rgb of row)
        rgb.forEach((value, axis) => close(value, source[0][0][axis], 1e-12));
    const expectedMosaic = [
      [
        [0.2, 0, 0],
        [0, 0.4, 0],
      ],
      [
        [0, 0.4, 0],
        [0, 0, 0.8],
      ],
    ];
    result.mosaic.forEach((row, y) =>
      row.forEach((rgb, x) =>
        rgb.forEach((v, c) => close(v, expectedMosaic[y][x][c], 1e-12)),
      ),
    );
    expect(result.psnr).toBeGreaterThan(280);
  });
});

describe('figure captions quote generated numbers', () => {
  it('wide-gamut captions match the optimal-solid check', async () => {
    const { volumeFigures } = await import('../src/volume-figures');
    const pairs = {
      ap1: 'acescg',
      dwg: 'dwg-linear',
      awg4: 'camera-arri4',
      sgamut3: 'camera-sgamut3',
    } as const;
    for (const [figure, key] of Object.entries(pairs)) {
      const text = volumeFigures.find((f) => f.id === figure)!.highlight;
      expect(text).toContain(`${reference.outsideOptimal[key]} / 729`);
    }
  });
});

describe('CCT and Duv against Colour Science 0.4.4 (Ohno 2013)', () => {
  it('recovers the temperature and the signed offset on both sides of each isotherm', () => {
    for (const { kelvin, duv, uv } of reference.cct.isotherms) {
      const result = cctDuv(uvToXy([uv[0], uv[1]]));
      expect(result).not.toBeNull();
      close(result!.cct, kelvin, 0.001);
      close(result!.duv, duv, 1e-10);
      const ends = isotherm(kelvin, Math.abs(duv));
      const drawn = xyToUv(ends[duv > 0 ? 0 : 1]);
      drawn.forEach((value, i) => close(value, uv[i], 1e-10));
    }
  });
  it('matches the independent Ohno calculation with the complete 1 nm observer', () => {
    reference.cct.xy.forEach((xy, i) => {
      const result = cctDuv(xy as [number, number]);
      expect(result).not.toBeNull();
      const { cct, duv } = result!;
      close(cct, reference.cct.cct[i], 0.1);
      close(duv, reference.cct.duv[i], 1e-6);
    });
  });
  it('classifies independent full-observer blackbodies at both temperature limits', () => {
    reference.blackbody.temperatures.forEach((t, i) => {
      const result = cctDuv(reference.blackbody.xy[i] as [number, number]);
      if (t < 1000 || t > 100000) {
        expect(result).toBeNull();
        return;
      }
      close(result!.cct, t, 0.001);
      close(result!.duv, 0, 1e-9);
    });
  });
  it('returns the input temperature for points on the Planckian locus', () => {
    for (const t of [1000, 1000.1, 2000, 3200, 5600, 9000, 99999, 100000]) {
      const result = cctDuv(blackbodyXy(t));
      expect(result).not.toBeNull();
      const { cct, duv } = result!;
      close(cct, t, t * 1e-4);
      close(duv, 0, 1e-6);
    }
  });
  it('rejects temperatures beyond either search boundary instead of reporting the endpoint', () => {
    for (const t of [800, 999.9, 100001, 200000, 1000000]) {
      expect(cctDuv(blackbodyXy(t))).toBeNull();
    }
  });
});

describe('code values', () => {
  it('maps full and legal (narrow) ranges', () => {
    expect(codeValue(0, 10, 'full')).toBe(0);
    expect(codeValue(1, 10, 'full')).toBe(1023);
    expect(codeValue(0, 10, 'legal')).toBe(64);
    expect(codeValue(1, 10, 'legal')).toBe(940);
    expect(codeValue(0, 8, 'legal')).toBe(16);
    expect(codeValue(1, 8, 'legal')).toBe(235);
    expect(codeValue(0.5, 8, 'full')).toBe(128);
    expect(codeValue(1.2, 10, 'legal')).toBe(1023);
  });
});

describe('exposure traces', () => {
  it('draws the zero slope of the clipped white plateau at +2.50 EV', () => {
    const clip = toneCurves.find((curve) => curve.id === 'clip')!;
    const trace = curveTrace(clip, [-8, 8], (ev) => 0.18 * 2 ** ev);
    expect(trace.slope.solid.find(([ev]) => ev === 2.5)).toEqual([2.5, 0]);
    expect(trace.samples.find((p) => p.ev === 2.5)).toMatchObject({
      signal: expect.closeTo(1, 12),
      slope: 0,
    });
    expect(trace.peak.ev).toBe(2.46);
  });
  it('includes every editable sample in its plotted paths and shares both ends of each nominal transition', () => {
    for (const curve of transferCurves) {
      const trace = curveTrace(curve, [-10, 10], (ev) => 2 ** ev);
      expect(trace.samples).toHaveLength(401);
      for (const axis of ['signal', 'slope'] as const) {
        const path = trace[axis];
        expect(path.solid.at(-1)).toEqual(path.dashed[0]);
        expect(path.dashed[0][0]).toBe(curve.extrapolateAfter);
        const vertices = new Map([...path.solid, ...path.dashed]);
        for (const sample of trace.samples) {
          expect(vertices.get(sample.ev)).toBe(sample[axis]);
        }
      }
    }
  });
});
