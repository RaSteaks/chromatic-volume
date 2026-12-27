import Color from 'colorjs.io';
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../src/model';
import { aces2 } from '../src/science/aces2';
import { D65_XY, xyzToXy } from '../src/science/linear';
import {
  monitorPresets,
  renderMonitor,
  renderMonitorFromAP0,
  type MonitorId,
} from '../src/science/monitor';
import { hlgEotf, pqDecode } from '../src/science/transfer';
import reference from './reference/monitor.json' with { type: 'json' };

const distance = (a: number[], b: number[]) =>
  Math.max(...a.map((value, i) => Math.abs(value - b[i])));

const samples = [...reference.ap0] as Vec3[];
for (const b of reference.levels)
  for (const g of reference.levels)
    for (const r of reference.levels) samples.push([r, g, b]);

// OCIO's float32 JMh path is most sensitive near zero in one channel.
// Even the largest allowance here is below a quarter of a 12-bit code.
const codeTolerance: Record<MonitorId, number> = {
  rec709: 3e-5,
  'p3-d65': 1e-5,
  'p3-dci': 5e-6,
  'dci-xyz': 3e-6,
  'pq-1000': 3e-6,
  'pq-4000': 4e-6,
  'hlg-1000': 3e-6,
  'pq-1000-2020': 2e-5,
  'pq-4000-2020': 6e-5,
};

describe('ACES 2.0 monitor rendering against OCIO 2.6 and Colour 0.4.4', () => {
  for (const preset of monitorPresets) {
    const expected = reference.outputs[preset.id];
    it(`matches ${preset.id} for the 9³ AP0 lattice, exposure ramp and extremes`, () => {
      expect(expected.signal).toHaveLength(samples.length);
      const errors = samples.map((sample, i) => {
        const output = renderMonitorFromAP0(sample, preset.id);
        return distance(output.signal, expected.signal[i]);
      });
      const worst = Math.max(...errors);
      expect(worst, `AP0 ${samples[errors.indexOf(worst)]}`).toBeLessThan(
        codeTolerance[preset.id],
      );
    });

    it(`keeps ${preset.id} readings, scope light and relative XYZ input consistent`, () => {
      reference.xyzD65.forEach((xyz, i) => {
        const display = renderMonitor(xyz as Vec3, preset.id);
        const ap0 = renderMonitorFromAP0(samples[i], preset.id);
        expect(distance(display.signal, ap0.signal)).toBeLessThan(3e-8);
        expect(display.nits).toBe(display.xyzNits[1]);
        expect(distance(display.xyzNits, expected.xyzNits[i])).toBeLessThan(
          2e-6 * preset.peak,
        );
        expect(
          distance(display.rec2020Nits, expected.rec2020Nits[i]),
        ).toBeLessThan(2e-6 * preset.peak);
      });
    });
  }

  it('preserves display luminance and separates BT.1886 codes from the SDR canvas', () => {
    const scene: Vec3 = [0.35, 0.18, 0.04];
    const xyz = new Color('srgb-linear', scene).to('xyz-d65').coords as Vec3;
    const display = renderMonitor(xyz, 'rec709');
    const decoded = display.signal.map((v) => v ** 2.4);
    expect(distance(decoded, aces2(scene))).toBeLessThan(1e-12);
    const preview = new Color('srgb', display.preview).to('srgb-linear');
    expect(distance(preview.coords as Vec3, decoded)).toBeLessThan(1e-12);
    expect(distance(display.preview, display.signal)).toBeGreaterThan(0.01);
  });

  it('distinguishes the DCI projector white from D65 DCDM and its XYZ scale', () => {
    const white: Vec3 = [4096, 4096, 4096];
    const projector = renderMonitorFromAP0(white, 'p3-dci');
    const cinema = renderMonitorFromAP0(white, 'dci-xyz');
    expect(distance(xyzToXy(projector.xyzNits), [0.314, 0.351])).toBeLessThan(
      1e-12,
    );
    expect(distance(xyzToXy(cinema.xyzNits), D65_XY)).toBeLessThan(1e-12);
    expect(cinema.nits).toBeCloseTo(48, 10);
    expect(cinema.signal.map((v) => Math.round(v * 4095))).toEqual([
      3883, 3960, 4092,
    ]);
    expect(distance(cinema.preview, projector.preview)).toBeLessThan(1e-12);
    expect(distance(cinema.rec2020Nits, projector.rec2020Nits)).toBeGreaterThan(
      1,
    );
  });

  it('resolves near-cancellation in P3-DCI after AP1 clipping and Bradford adaptation', () => {
    const boundary = reference.dciBoundary;
    const output = renderMonitorFromAP0(boundary.ap0 as Vec3, 'p3-dci');
    // The red channel is ~0.00019 cd/m² after nearly equal terms cancel.
    // Its inverse EOTF magnifies a sub-0.00005 cd/m² difference with OCIO.
    const linear = (codes: number[]) => codes.map((v) => 48 * v ** 2.6);
    expect(
      distance(linear(output.signal), linear(boundary.signal)),
    ).toBeLessThan(5e-5);
    expect(distance(output.signal, boundary.signal)).toBeLessThan(1 / 1023);
    expect(output.signalClipped).toBe(false);
  });

  it('keeps HLG on the standard inverse OOTF below the OCIO surround floor', () => {
    let belowFloor = 0;
    samples.forEach((sample, i) => {
      const display = renderMonitorFromAP0(sample, 'hlg-1000');
      const error = distance(display.signal, reference.ocioHlg[i]);
      if (error < 1e-5) return;
      // OCIO scales Y by 3^1.2 / 1000, then limits the gain input to 1e-4.
      expect(display.nits).toBeLessThan((1e-4 * 1000) / 3 ** 1.2);
      expect(Math.max(...display.signal)).toBeGreaterThan(
        Math.max(...reference.ocioHlg[i]),
      );
      belowFloor++;
    });
    expect(belowFloor).toBeGreaterThan(0);
  });

  it('measures the transmitted HLG and PQ signal after clipping', () => {
    const highlight: Vec3 = [1.96, 0.445, 10.56];
    const hlg = renderMonitorFromAP0(highlight, 'hlg-1000');
    expect(hlg.signalClipped).toBe(true);
    expect(Math.max(...hlg.signal)).toBe(1);
    expect(distance(hlg.rec2020Nits, hlgEotf(hlg.signal))).toBeLessThan(1e-10);
    const red: Vec3 = [0.19202511, 0.024120342, 0.00003026146];
    const pq = renderMonitorFromAP0(red, 'pq-1000');
    expect(pq.signalClipped).toBe(true);
    expect(distance(pq.rec2020Nits, pq.signal.map(pqDecode))).toBeLessThan(
      1e-10,
    );
    expect(pq.preview[1]).toBeLessThan(0);
    const fullGamut = renderMonitorFromAP0(red, 'pq-1000-2020');
    expect(fullGamut.signalClipped).toBe(false);
    expect(distance(fullGamut.signal, pq.signal)).toBeGreaterThan(0.01);
  });
});
