import Color from 'colorjs.io';
import { describe, expect, it } from 'vitest';
import { csvFile } from '../src/csv';
import type { Vec3 } from '../src/model';
import { createLattice } from '../src/figures/lattice';
import { toneCurves, toneCurvesSrgb } from '../src/figures/curves';
import { acesLatticeRows, transformLattices } from '../src/figures/transform';
import { renderMonitor } from '../src/science/monitor';
import acesReference from './reference/aces2.json' with { type: 'json' };
import monitorReference from './reference/monitor.json' with { type: 'json' };

describe('geometric morph labels and current-frame readouts', () => {
  it('shares the BT.1886 default and the ACES sRGB toe between both plots', () => {
    const curve = toneCurves.find((entry) => entry.id === 'aces')!;
    const web = toneCurvesSrgb.find((entry) => entry.id === 'aces')!;
    const frame = transformLattices.aces.keyframes[1];
    const reference = transformLattices.acesSrgb.keyframes[1];
    const { grey, ev } = acesReference.lattice;
    const { neutral } = acesReference;
    const chart = monitorReference.rec709Chart;
    for (const [i, stop] of chart.stops.entries()) {
      const value = grey * 2 ** stop;
      const u = (stop + ev) / (2 * ev);
      const node: Vec3 = [u, u, u];
      const expected = neutral.srgb[neutral.ev.indexOf(stop)];
      expect(curve.value(value)).toBeCloseTo(chart.neutral[i][0], 6);
      expect(web.value(value)).toBeCloseTo(expected[0], 6);
      frame
        .position(node)
        .forEach((v, axis) => expect(v).toBeCloseTo(chart.neutral[i][axis], 6));
      reference
        .position(node)
        .forEach((v, axis) => expect(v).toBeCloseTo(expected[axis], 6));
      expect(frame.color(node)).toEqual(reference.color(node));
      expect(frame.color(node)).not.toEqual(frame.position(node));
    }
  });

  it('plots the full OCIO 9³ lattice in the selected encoding and exports the same numbers', () => {
    const spec = transformLattices.aces;
    const frame = spec.keyframes[1];
    const web = transformLattices.acesSrgb.keyframes[1];
    const rows = acesLatticeRows('bt1886', spec.swatches[0], 'output');
    expect(rows).toHaveLength(729);
    expect(rows.filter((row) => row.selected)).toEqual([rows[364]]);
    expect(rows[364].stage).toBe('output');
    expect(rows[364].encoding).toBe('BT.1886');
    let maxBt1886 = 0;
    let maxSrgb = 0;
    for (const [i, row] of rows.entries()) {
      const node: Vec3 = [
        (i % 9) / 8,
        (Math.floor(i / 9) % 9) / 8,
        Math.floor(i / 81) / 8,
      ];
      const position = frame.position(node);
      expect([row.signal_r, row.signal_g, row.signal_b]).toEqual(position);
      expect(web.color(node)).toEqual(frame.color(node));
      // Enter through the same relative XYZ boundary as the film workspace.
      const xyz = Color.Space.get('srgb-linear').to('xyz-d65', [
        row.scene_r,
        row.scene_g,
        row.scene_b,
      ]) as Vec3;
      const monitor = renderMonitor(xyz, 'rec709');
      expect(row.display_y_cd_m2).toBeCloseTo(monitor.nits, 9);
      for (const axis of [0, 1, 2]) {
        expect(position[axis]).toBeCloseTo(monitor.signal[axis], 9);
        expect(frame.color(node)[axis]).toBeCloseTo(monitor.preview[axis], 9);
        maxBt1886 = Math.max(
          maxBt1886,
          Math.abs(
            position[axis] - monitorReference.rec709Chart.signal[i][axis],
          ),
        );
        maxSrgb = Math.max(
          maxSrgb,
          Math.abs(
            web.position(node)[axis] - acesReference.lattice.srgb[i][axis],
          ),
        );
      }
    }
    expect(maxBt1886).toBeLessThan(1e-5);
    expect(maxSrgb).toBeLessThan(2e-5);
  });

  it('adds a tracked off-grid swatch once and keeps luminance in both CSV snapshots', async () => {
    const red = transformLattices.aces.swatches.find(
      (item) => item.label === '高亮红',
    )!;
    const rows = acesLatticeRows('bt1886', red, 'input');
    const srgb = acesLatticeRows('srgb', red, 'output');
    expect(rows).toHaveLength(730);
    const point = rows[729];
    expect(point.stage).toBe('input');
    expect(point.node_index).toBeNull();
    expect(point.tracked_label).toBe(red.label);
    expect(point.ev_r).toBeCloseTo(5.2, 12);
    expect(point.display_y_cd_m2).toBe(srgb[729].display_y_cd_m2);
    expect(point.signal_r).not.toBe(srgb[729].signal_r);
    expect(point.signal_r).toBe(
      transformLattices.aces.keyframes[1].position(red.u)[0],
    );
    const text = await csvFile(srgb).text();
    expect(text.split('\r\n')).toHaveLength(731);
    expect(text).toContain(`,true,${red.label},`);
    expect(text).toContain(`,sRGB-Piecewise,full,${srgb[729].signal_r},`);
  });

  it('keeps the Minimal AgX and Blender comparison in its original sRGB domain', () => {
    const spec = transformLattices.agx;
    const sample = spec.swatches.find((item) => item.label === '蓝色对照')!;
    expect(spec.keyframes[1].name).toContain('sRGB');
    expect(spec.keyframes[1].position(sample.u)[0]).toBeCloseTo(0.22238, 5);
    expect(sample.blenderSrgb?.[0]).toBeCloseTo(0.01124, 5);
  });
  it('labels only endpoints as tone-map results and distinguishes coordinate domains', () => {
    const spec = transformLattices.aces;
    const lattice = createLattice(spec.keyframes, [[0.5, 0.5, 0.5]]);
    expect(lattice(0).label).toBe(spec.keyframes[0].name);
    expect(lattice(0).axes).toEqual(['R EV', 'G EV', 'B EV']);
    for (const t of [0.01, 0.5, 0.6, 0.99]) {
      expect(lattice(t).label).toMatch(/^过渡示意：/);
      expect(lattice(t).axes).toEqual(['R（过渡）', 'G（过渡）', 'B（过渡）']);
    }
    expect(lattice(0.6).positions[0][0]).toBeCloseTo(0.424260209732613, 12);
    expect(lattice(1).positions[0][0]).toBeCloseTo(0.383117607612057, 12);
    const web = createLattice(transformLattices.acesSrgb.keyframes, [
      [0.5, 0.5, 0.5],
    ]);
    expect(web(0.6).positions[0][0]).toBeCloseTo(0.4022745212679066, 12);
    expect(web(1).positions[0][0]).toBeCloseTo(0.34918907603072, 12);
    expect(lattice(1).label).toBe(spec.keyframes[1].name);
    expect(lattice(1).axes).toEqual(['R′', 'G′', 'B′']);
  });

  it('counts the plotted AP1 nodes throughout the second RGC segment', () => {
    const samples: Vec3[] = [];
    for (let r = 0; r <= 8; r++)
      for (let g = 0; g <= 8; g++)
        for (let b = 0; b <= 8; b++) samples.push([r / 8, g / 8, b / 8]);
    const spec = transformLattices.rgc;
    const lattice = createLattice(spec.keyframes, samples);
    for (const t of [0, 0.5, 0.99])
      expect(spec.readout!(t, lattice(t).positions)).toBe('');
    for (const [t, expected] of [
      [1, 206],
      [1.6, 117],
      [2, 0],
    ]) {
      const current = lattice(t);
      const outside = current.positions.filter((p) =>
        p.some((v) => v < -1e-9),
      ).length;
      expect(outside).toBe(expected);
      expect(spec.readout!(t, current.positions)).toBe(
        `当前 AP1 晶格：${outside} / 729 个节点在 AP1 之外（含负通道）`,
      );
      expect(current.axes).toEqual(['R AP1', 'G AP1', 'B AP1']);
    }
    expect(lattice(1).label).toBe(spec.keyframes[1].name);
    expect(lattice(1.6).label).toMatch(/^过渡示意：/);
    expect(lattice(2).label).toBe(spec.keyframes[2].name);
    // AP1 gamut membership has no upper bound of 1; this is not cube clipping.
    expect(lattice(2).positions.some((p) => p.some((v) => v > 1))).toBe(true);
    const current = lattice(1.6);
    const position = current.positions.find((p) => p.some((v) => v < 0))!;
    const display = new Color('acescg', position).to('srgb').coords;
    // Extended sRGB: the display layer clips, so Display P3 keeps its range.
    expect(spec.display!(position, 1.6)).toEqual(display.map((v) => v ?? 0));
    const sGamutRed = spec.keyframes[0].color([1, 0, 0]);
    expect(sGamutRed.some((v) => v < 0 || v > 1)).toBe(true);
  });
});
