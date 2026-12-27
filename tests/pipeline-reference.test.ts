import { describe, expect, it } from 'vitest';
import {
  decodePipeline,
  initialPipeline,
  pipelineProcessor,
  type PipelineSample,
  type PipelineView,
} from '../src/science/pipeline';
import { grayIndex, testFrame } from '../src/science/test-frame';
import reference from './reference/pipeline.json' with { type: 'json' };

type ReferenceCase = (typeof reference.cases)[number];

function compare(actual: number[], expected: number[], tolerance: number) {
  const error = Math.max(...actual.map((v, i) => Math.abs(v - expected[i])));
  expect(error, `${actual} vs ${expected}`).toBeLessThan(tolerance);
}

function checkGrade(
  actual: PipelineSample['work'],
  expected: ReferenceCase['work'],
) {
  compare(actual.input, expected.input, 1e-10);
  compare(actual.raw, expected.raw, 1e-10);
  compare(actual.output, expected.output, 1e-10);
  expect(actual.limited).toBe(expected.limited);
  // The one-sided half-float limit case reaches tens of thousands in AP0.
  compare(actual.ap0, expected.ap0, 1e-9);
}

function checkMonitor(
  actual: PipelineSample['b'],
  expected: ReferenceCase['a' | 'b'],
) {
  if (actual === null || expected === null) {
    expect(actual).toEqual(expected);
    return;
  }
  // CPU OCIO supplies float32 signals. Bound the decoded-light error by
  // stimulus magnitude too, so HDR tolerances cannot hide a shadow error.
  const tolerance = Math.min(
    0.005,
    4e-6 * Math.max(0.01, ...expected.rec2020Nits),
  );
  compare(actual.signal, expected.signal, 3e-6);
  compare(actual.xyzNits, expected.xyzNits, tolerance);
  compare(actual.rec2020Nits, expected.rec2020Nits, tolerance);
  expect(Math.abs(actual.nits - expected.xyzNits[1])).toBeLessThan(tolerance);
  if (actual.ictcp && expected.ictcp)
    compare(actual.ictcp, expected.ictcp, 1e-6);
  else expect(actual.ictcp).toEqual(expected.ictcp);
}

describe('Manual camera codes through the complete film pipeline', () => {
  it.each(reference.cases)(
    '$name · $camera → $workspace → $target',
    (sample) => {
      let view: PipelineView = 'pipeline';
      if (sample.comparison === 'workspace') view = 'workspace';
      else if (sample.comparison) view = 'monitor';
      const settings = decodePipeline(
        JSON.stringify({
          ...initialPipeline(),
          camera: sample.camera,
          probe: sample.log,
          exposure: sample.exposure,
          contrast: sample.contrast,
          saturation: sample.saturation,
          work: sample.workspace,
          monitor: sample.target,
          reference: view === 'monitor' ? sample.comparison : 'pq-4000',
        }),
      );
      if (!settings?.probe)
        throw new Error(`Invalid reference input ${sample.name}`);

      // The manual probe must override the virtual camera's neutral source.
      const process = pipelineProcessor(settings, view);
      const actual = process(testFrame[grayIndex], settings.probe);
      expect(actual.log).toEqual(sample.log);
      compare(actual.decoded, sample.decoded, 1e-10);
      compare(actual.exposed, sample.exposed, 1e-10);
      checkGrade(actual.work, sample.work);
      if (sample.other) checkGrade(actual.other, sample.other);
      checkMonitor(actual.a, sample.a);
      checkMonitor(actual.b, sample.b);
      // A single monitor or a P3 sample outside BT.2020 has no valid ΔEITP.
      if (actual.delta === null || sample.delta === null)
        expect(actual.delta).toBe(sample.delta);
      else expect(Math.abs(actual.delta - sample.delta)).toBeLessThan(1e-4);
    },
  );
});
