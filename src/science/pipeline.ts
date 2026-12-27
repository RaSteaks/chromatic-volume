import { cameraPresets } from '../camera-transfers';
import {
  decodeRgb,
  emptyEncoding,
  encodeRgb,
  encodeTransfer,
  filmEncodings,
} from '../color-management';
import type { Vec3 } from '../model';
import { aces2065FromXyzD65 } from './aces2';
import { gradingSignal } from './grading';
import { deltaEITP, inICtCpDomain, rec2020ToICtCp } from './ictcp';
import {
  monitorPresets,
  renderMonitorFromAP0,
  type MonitorId,
} from './monitor';
import { grayIndex, patchIndex, testFrame } from './test-frame';

export const cameras = cameraPresets.map((preset) => ({
  ...emptyEncoding(),
  ...preset,
  id: `${preset.gamut}-${preset.gamma}` as const,
}));
export const workspaces = [
  { id: 'dwg-intermediate', name: 'DWG / Intermediate' },
  { id: 'acescct', name: 'ACEScct · AP1' },
] as const;
export type Workspace = (typeof workspaces)[number]['id'];
export type PipelineView = 'pipeline' | 'workspace' | 'monitor';
export interface PipelineState {
  camera: (typeof cameras)[number]['id'];
  work: Workspace;
  monitor: MonitorId;
  reference: MonitorId;
  exposure: number;
  contrast: number;
  saturation: number;
  selected: number;
  probe: Vec3 | null;
  range: 'legal' | 'full';
  scope: 'waveform' | 'parade' | 'vectorscope';
}

export function initialPipeline(): PipelineState {
  return {
    camera: 'camera-arri4-logc4',
    work: 'dwg-intermediate',
    monitor: 'rec709',
    reference: 'pq-1000',
    exposure: 0,
    contrast: 1,
    saturation: 1,
    selected: grayIndex,
    probe: null,
    range: 'legal',
    scope: 'waveform',
  };
}

// A query parameter, not a device preference. Opening a clean URL always
// restores the same exposure, camera, grading operation and pixel.
export function decodePipeline(value: string | null): PipelineState | null {
  if (!value) return initialPipeline();
  if (value.length > 640) return null;
  let data: unknown;
  try {
    data = JSON.parse(value);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const p = data as Record<string, unknown>;
  const camera = cameras.find((c) => c.id === p.camera);
  const work = workspaces.find((w) => w.id === p.work);
  const output = monitorPresets.find((m) => m.id === p.monitor);
  const reference = monitorPresets.find((m) => m.id === p.reference);
  const control = (x: unknown, min: number, max: number): x is number =>
    typeof x === 'number' &&
    x >= min &&
    x <= max &&
    Math.round(x * 100) / 100 === x;
  if (
    !camera ||
    !work ||
    !output ||
    !reference ||
    !control(p.exposure, -4, 4) ||
    !control(p.contrast, 0.5, 1.5) ||
    !control(p.saturation, 0, 2) ||
    typeof p.selected !== 'number' ||
    !Number.isInteger(p.selected) ||
    p.selected < 0 ||
    p.selected >= testFrame.length ||
    (p.range !== 'legal' && p.range !== 'full') ||
    (p.scope !== 'waveform' &&
      p.scope !== 'parade' &&
      p.scope !== 'vectorscope') ||
    (p.probe !== null &&
      (!Array.isArray(p.probe) ||
        p.probe.length !== 3 ||
        !p.probe.every((v) => typeof v === 'number' && v >= 0 && v <= 1)))
  )
    return null;
  return {
    camera: camera.id,
    work: work.id,
    monitor: output.id,
    reference: reference.id,
    exposure: p.exposure,
    contrast: p.contrast,
    saturation: p.saturation,
    selected: p.selected,
    range: p.range,
    scope: p.scope,
    probe: p.probe as Vec3 | null,
  };
}

/** Only the scene working space and supported PQ sampling limit carry
 * into independent 3D experiments. A LUT or Look has its own adjustments. */
export function volumeDefaults(value: string) {
  const settings = decodePipeline(value);
  if (!settings) return null;
  const output = monitorPresets.find((m) => m.id === settings.monitor)!;
  return {
    lookSpace: settings.work,
    hdrPeak: output.peak === 4000 ? 4000 : 1000,
  } as const;
}

export function alternateSpace(work: Workspace): Workspace {
  return work === 'acescct' ? 'dwg-intermediate' : 'acescct';
}

function workTransform(work: Workspace, settings: PipelineState) {
  const encoding = { ...emptyEncoding(), ...filmEncodings[work] };
  const pivot = encodeTransfer(0.18, encoding.gamma);
  return (xyz: Vec3) => {
    const input = encodeRgb(xyz, encoding);
    const mean = (input[0] + input[1] + input[2]) / 3;
    // The same two grading controls in both encodings. Equal RGB offsets
    // preserve the neutral axis. Each log uses its own encoded 18% pivot.
    const raw = input.map(
      (code) =>
        code +
        (settings.contrast - 1) * (code - pivot) +
        settings.contrast * (settings.saturation - 1) * (code - mean),
    ) as Vec3;
    const output = gradingSignal(raw, work);
    const limited = output !== raw;
    const ap0 = aces2065FromXyzD65(decodeRgb(output, encoding));
    return { input, raw, limited, output, ap0 };
  };
}

function displaySignal(ap0: Vec3, monitor: MonitorId) {
  const result = renderMonitorFromAP0(ap0, monitor);
  const ictcp = inICtCpDomain(result.rec2020Nits)
    ? rec2020ToICtCp(result.rec2020Nits)
    : null;
  return { ...result, ictcp };
}

/** A and B differ in exactly one variable. At capture we only need A.
 * All output measurements are made before browser gamut clipping. */
export function pipelineProcessor(settings: PipelineState, view: PipelineView) {
  const camera = cameras.find((c) => c.id === settings.camera)!;
  const grade = workTransform(settings.work, settings);
  const compare = workTransform(alternateSpace(settings.work), settings);
  const scale = 2 ** settings.exposure;
  return (source: Vec3, manual: Vec3 | null = null) => {
    // A virtual camera observing the same test scene. Preserve excursions
    // in the floating-point recording. A manual patch is already encoded.
    const log = manual ?? encodeRgb(source, camera);
    const decoded = decodeRgb(log, camera);
    const exposed = decoded.map((v) => v * scale) as Vec3;
    const work = grade(exposed);
    const other = view === 'workspace' ? compare(exposed) : work;
    const a = displaySignal(work.ap0, settings.monitor);
    const b =
      view === 'pipeline'
        ? null
        : displaySignal(
            other.ap0,
            view === 'monitor' ? settings.reference : settings.monitor,
          );
    const delta = a.ictcp && b?.ictcp ? deltaEITP(a.ictcp, b.ictcp) : null;
    return {
      log,
      logOutside: log.some((v) => v < 0 || v > 1),
      decoded,
      exposed,
      work,
      other,
      a,
      b,
      delta,
    };
  };
}
export type PipelineSample = ReturnType<ReturnType<typeof pipelineProcessor>>;

export function renderTestFrame(settings: PipelineState, view: PipelineView) {
  const process = pipelineProcessor(settings, view);
  const unique = new Map<Vec3, PipelineSample>();
  return testFrame.map((source) => {
    const cached = unique.get(source);
    if (cached) return cached;
    const sample = process(
      source,
      source === testFrame[patchIndex] ? settings.probe : null,
    );
    unique.set(source, sample);
    return sample;
  });
}
