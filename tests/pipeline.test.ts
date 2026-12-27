import { describe, expect, test } from 'vitest';
import { pipelineRows, signalFrame } from '../src/figures/pipeline-data';
import type { Vec3 } from '../src/model';
import {
  cameras,
  decodePipeline,
  initialPipeline,
  pipelineProcessor,
  renderTestFrame,
} from '../src/science/pipeline';
import {
  frameWidth,
  grayIndex,
  patchIndex,
  testFrame,
} from '../src/science/test-frame';
import { monitorPresets } from '../src/science/monitor';
import { toneCurves, toneCurvesSrgb } from '../src/figures/curves';

const gray = testFrame[grayIndex];
const colour = testFrame[patchIndex];

describe('scene → working signal → display', () => {
  test('all camera presets encode a common stimulus, exposure is applied after recording', () => {
    for (const camera of cameras) {
      const settings = { ...initialPipeline(), camera: camera.id };
      const zero = pipelineProcessor(settings, 'pipeline')(gray);
      const plus = pipelineProcessor(
        { ...settings, exposure: 1 },
        'pipeline',
      )(gray);
      expect(zero.decoded[1]).toBeCloseTo(0.18, 5);
      expect(zero.work.input[1]).toBeCloseTo(0.336043, 5);
      expect(plus.log).toEqual(zero.log);
      expect(plus.exposed[1]).toBeCloseTo(0.36, 5);
      expect(plus.a.nits).toBeGreaterThan(zero.a.nits);
      if (camera.gamma === 'slog3')
        expect(zero.log[1] * 1023).toBeCloseTo(420, 2);
    }
  });
  test('a neutral grade preserves both branches even at a different output reference', () => {
    for (const monitor of monitorPresets) {
      const process = pipelineProcessor(
        { ...initialPipeline(), monitor: monitor.id },
        'workspace',
      );
      const sample = process(colour);
      expect(sample.work.input).not.toEqual(sample.other.input);
      expect(sample.delta).toBeCloseTo(0, 8);
      expect(sample.b!.nits).toBeCloseTo(sample.a.nits, 9);
    }
    const process = pipelineProcessor(
      { ...initialPipeline(), saturation: 1.3 },
      'workspace',
    );
    expect(process(colour).delta).toBeGreaterThan(3);
    expect(process(gray).delta).toBeCloseTo(0, 4);
  });
  test('work and display comparisons change exactly one coordinate system at a time', () => {
    const settings = {
      ...initialPipeline(),
      contrast: 1.1,
      saturation: 1.3,
      exposure: 1,
    };
    const grade = pipelineProcessor(settings, 'workspace')(colour);
    const master = pipelineProcessor(settings, 'monitor')(colour);
    expect(master.work).toEqual(master.other);
    expect(master.a).toEqual(grade.a);
    expect(master.a.signal).not.toEqual(master.b!.signal);
    const swap = pipelineProcessor(
      { ...settings, monitor: settings.reference, reference: settings.monitor },
      'monitor',
    )(colour);
    expect(swap.b).toEqual(master.a);
    expect(swap.delta).toBe(master.delta);
  });
  test('manual camera excursions preserve raw Log and cannot overflow a working decode', () => {
    const settings = {
      ...initialPipeline(),
      contrast: 0.5,
      saturation: 2,
      exposure: 4,
    };
    for (const probe of [
      [0, 1, 0],
      [0, 0, 1],
    ] as Vec3[]) {
      const sample = pipelineProcessor(settings, 'workspace')(colour, probe);
      expect(sample.work.limited || sample.other.limited).toBe(true);
      expect(sample.log).toEqual(probe);
      for (const v of [
        ...sample.work.ap0,
        ...sample.other.ap0,
        ...sample.a.signal,
        ...sample.b!.signal,
      ])
        expect(Number.isFinite(v)).toBe(true);
    }
  });
  test('the wedge is linear-light, +6 stops survives capture and the grey maps to the nominal SDR reference', () => {
    const settings = initialPipeline();
    const frame = renderTestFrame(settings, 'pipeline');
    expect(frame[grayIndex].a.nits).toBeCloseTo(10, 3);
    const upper = grayIndex + Math.floor((frameWidth * 6) / 13);
    expect(frame[upper].decoded[1]).toBeCloseTo(11.52, 9);
    for (const curves of [toneCurves, toneCurvesSrgb]) {
      const aces = curves.find((c) => c.id === 'aces')!;
      expect(aces.light!(0.18) * 100).toBeCloseTo(frame[grayIndex].a.nits, 5);
      expect(aces.value(0.18)).toBeCloseTo(
        curves === toneCurves ? 0.3831176076 : 0.349189076,
        8,
      );
    }
  });
});

describe('spatial signals and sharing', () => {
  test('a changed camera patch only replaces its own column segment', () => {
    const settings = {
      ...initialPipeline(),
      probe: [0.2, 0.3, 0.4] as Vec3,
      selected: patchIndex,
    };
    const image = signalFrame(renderTestFrame(settings, 'monitor'), settings);
    expect(image.samples[patchIndex].log).toEqual(settings.probe);
    expect(image.samples[grayIndex].decoded[1]).toBeCloseTo(0.18, 10);
    const csv = pipelineRows(
      image,
      'monitor',
      settings,
      'https://example.org/',
    );
    expect(csv.filter((r) => r.selected)).toEqual([csv[patchIndex]]);
    const p = image.scope!.pixels[patchIndex];
    expect(csv[patchIndex]).toMatchObject({
      x: patchIndex % frameWidth,
      manual_patch: true,
      camera_log_b: 0.4,
      signal_g: p.rgb[1],
      code_r: p.rgbCode[0],
      y_prime_code: p.ycbcrCode[0],
      cb_code: p.ycbcrCode[1],
      delta_e_itp: image.samples[patchIndex].delta,
    });
    expect(csv[grayIndex]).toMatchObject({
      code_g: 400,
      cb_code: 512,
      cr_code: 512,
    });
  });
  test('a DCDM master retains its native XYZ codes and has no video matrix', () => {
    const settings = { ...initialPipeline(), monitor: 'dci-xyz' as const };
    const sample = pipelineProcessor(settings, 'monitor')(gray);
    const data = signalFrame([sample], settings);
    expect(data.scope).toBeNull();
    expect(data.channels).toEqual(['X′', 'Y′', 'Z′']);
    expect(data.bits).toBe(12);
    expect(data.range).toBe('full');
    expect(data.codes[0][1]).toBe(
      Math.round((sample.a.nits / 52.37) ** (1 / 2.6) * 4095),
    );
    const row = pipelineRows(data, 'monitor', settings, '')[0];
    expect(row).toMatchObject({
      signal_Y: sample.a.signal[1],
      matrix: null,
      y_prime_code: null,
    });
    expect(row).not.toHaveProperty('signal_g');
  });
  test('a malformed or ambiguous share cannot inject controls or an invalid pixel index', () => {
    const state = {
      ...initialPipeline(),
      selected: patchIndex,
      exposure: 0.29,
      probe: [1, 0.55, 0],
    };
    expect(decodePipeline(JSON.stringify(state))).toEqual(state);
    for (const p of [
      { probe: [-1, 1, 0] },
      { probe: [null, 0, 1] },
      { monitor: 'srgb' },
      { reference: 'invalid' },
      { work: 'camera' },
      { camera: 'arri' },
      { contrast: 0.202 },
      { exposure: 0.123 },
      { range: 'tv' },
      { scope: 'xy' },
      { selected: testFrame.length },
      { selected: 0.5 },
    ])
      expect(decodePipeline(JSON.stringify({ ...state, ...p }))).toBeNull();
    expect(decodePipeline('bad')).toBeNull();
    expect(decodePipeline(null)).toEqual(initialPipeline());
  });
});
