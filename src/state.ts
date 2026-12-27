import { gamuts, transfers } from './color-management';
import type { DisplayGamut } from './display';
import { colorSources, getTarget } from './targets';
import {
  clamp,
  commonPlots,
  lookSpaces,
  defaultState,
  definitions,
  MIN_ZOOM,
  MAX_ZOOM,
  type LabState,
  type Stage,
} from './model';

export function encodeState(state: LabState): string {
  return JSON.stringify({ ...state, v: 3 });
}

// Shared URLs are the only untrusted model boundary. Validate the complete shape once.
export function decodeState(serialized: string): LabState | null {
  if (serialized.length > 12000) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    return null;
  }
  if (
    !isRecord(parsed) ||
    (parsed.v !== 1 && parsed.v !== 2 && parsed.v !== 3) ||
    !Array.isArray(parsed.stages) ||
    parsed.stages.length !== definitions.length
  )
    return null;
  const stages: Stage[] = [];
  const seen = new Set<string>();
  for (const candidate of parsed.stages) {
    if (
      !isRecord(candidate) ||
      typeof candidate.id !== 'string' ||
      seen.has(candidate.id) ||
      typeof candidate.enabled !== 'boolean' ||
      !isRecord(candidate.values)
    )
      return null;
    const definition = definitions.find((item) => item.id === candidate.id);
    if (!definition) return null;
    seen.add(definition.id);
    const values: Record<string, number> = {};
    for (const parameter of definition.parameters) {
      const value = candidate.values[parameter.key];
      if (typeof value !== 'number' || !Number.isFinite(value)) return null;
      values[parameter.key] = clamp(value, parameter.min, parameter.max);
    }
    stages.push({ id: definition.id, enabled: candidate.enabled, values });
  }
  const state = defaultState();
  state.stages = stages;
  if (parsed.v === 3) {
    const space = lookSpaces.find((id) => id === parsed.lookSpace);
    if (
      !space ||
      (parsed.hdrPeak !== 1000 &&
        parsed.hdrPeak !== 4000 &&
        parsed.hdrPeak !== 10000)
    )
      return null;
    state.lookSpace = space;
    state.hdrPeak = parsed.hdrPeak;
  } else {
    // Legacy looks ran in extended sRGB even when the source was wide gamut.
    state.lookSpace = 'srgb';
  }
  if (parsed.lutHash !== undefined && parsed.lutHash !== '') {
    if (
      typeof parsed.lutHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(parsed.lutHash)
    )
      return null;
    state.lutHash = parsed.lutHash;
  }
  if (parsed.selectedStage !== undefined) {
    const selected = stages.find((stage) => stage.id === parsed.selectedStage);
    if (!selected) return null;
    state.selectedStage = selected.id;
  }
  if (parsed.exportSamples !== undefined) {
    if (parsed.exportSamples !== 'in-domain' && parsed.exportSamples !== 'all')
      return null;
    state.exportSamples = parsed.exportSamples;
  }
  if (parsed.interpolation !== undefined) {
    if (
      parsed.interpolation !== 'trilinear' &&
      parsed.interpolation !== 'tetrahedral'
    )
      return null;
    state.interpolation = parsed.interpolation;
  } else state.interpolation = 'trilinear';
  for (const key of ['equalAxes', 'flatColors'] as const) {
    if (parsed[key] !== undefined && typeof parsed[key] !== 'boolean')
      return null;
    state[key] = parsed[key] === undefined ? false : parsed[key];
  }
  if (parsed.plot !== undefined) {
    if (
      typeof parsed.plot !== 'string' ||
      (parsed.plot !== 'native' && !commonPlots.includes(parsed.plot))
    )
      return null;
    state.plot = parsed.plot;
  }
  for (const key of ['lutInput', 'lutOutput'] as const) {
    const value = parsed[key];
    if (value === undefined) continue;
    if (
      !isRecord(value) ||
      typeof value.gamut !== 'string' ||
      (value.gamut !== '' && !gamuts.some((g) => g.id === value.gamut)) ||
      (value.gamma === 'hlg' && value.gamut !== 'rec2020-linear') ||
      (value.gamma !== '' && !transfers.some((g) => g.id === value.gamma)) ||
      typeof value.black !== 'number' ||
      typeof value.white !== 'number' ||
      !Number.isFinite(value.black) ||
      !Number.isFinite(value.white) ||
      value.black < 0 ||
      value.black > 10 ||
      value.white < 20 ||
      value.white > 1000 ||
      value.white <= value.black
    )
      return null;
    state[key] = {
      gamut: value.gamut,
      gamma: value.gamma as typeof state.lutInput.gamma,
      black: value.black,
      white: value.white,
    };
  }

  // Only legacy shares may omit the original sRGB source.
  if (parsed.v === 3 && typeof parsed.source !== 'string') return null;
  if (
    parsed.source !== undefined &&
    !colorSources.some((source) => source.id === parsed.source)
  )
    return null;
  state.source = typeof parsed.source === 'string' ? parsed.source : 'srgb';
  const bounds = {
    strength: [0, 1],
    yaw: [-Math.PI * 2, Math.PI * 2],
    pitch: [-Math.PI / 2, Math.PI / 2],
    zoom: [0, MAX_ZOOM],
    pointSize: [0.5, 1.6],
  } as const;
  for (const key of Object.keys(bounds) as (keyof typeof bounds)[]) {
    const value = parsed[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    state[key] = clamp(value, ...bounds[key]);
  }
  // A shared fit can be smaller than the ordinary manual zoom range for
  // very extended colour coordinates. A zero scale cannot project a figure.
  if (state.zoom === 0) state.zoom = MIN_ZOOM;
  // Published v1 states used the BT.709 matrix on sRGB code values in either
  // native panel. Keep that definition on replay and on subsequent shares.
  const sharedModel = (id: unknown) =>
    parsed.v === 1 && id === 'ycbcr709' ? 'ycbcr-srgb' : id;
  const target = sharedModel(parsed.target);
  if (
    ![5, 9, 13].includes(Number(parsed.density)) ||
    typeof target !== 'string' ||
    (!getTarget(target) && !['stages', 'lut'].includes(target))
  )
    return null;
  state.density = Number(parsed.density);
  state.target = target;
  if (parsed.pinned != null) {
    const point = parsed.pinned;
    if (
      typeof point !== 'number' ||
      !Number.isInteger(point) ||
      point < 1 ||
      point > state.density ** 3
    )
      return null;
    state.pinned = point;
  }
  const isolation = parsed.isolation ?? 'all';
  if (
    isolation !== 'all' &&
    isolation !== 'negative' &&
    isolation !== 'target-negative' &&
    isolation !== 'display' &&
    isolation !== 'loss' &&
    isolation !== 'domain' &&
    isolation !== 'hdr'
  )
    return null;
  state.isolation = isolation;
  const slice = parsed.slice ?? 'off';
  if (slice !== 'off' && slice !== 'lightness' && slice !== 'hue') return null;
  state.slice = slice;
  for (const key of ['sliceL', 'sliceHue'] as const) {
    const value = parsed[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    state[key] = clamp(value, 0, key === 'sliceL' ? 1 : 360);
  }
  if (['lut', 'stages'].includes(state.target) && state.plot === 'native')
    state.plot = parsed.v === 3 ? 'dwg-intermediate' : 'oklab';
  for (const key of ['preserve', 'vectors', 'axes'] as const) {
    if (typeof parsed[key] !== 'boolean') return null;
    state[key] = parsed[key];
  }
  // Figure fields were added later; absent values keep the defaults.
  for (const key of ['overlayOptimal', 'overlayPointer'] as const) {
    if (parsed[key] === undefined) continue;
    if (typeof parsed[key] !== 'boolean') return null;
    state[key] = parsed[key];
  }
  if (parsed.compare !== undefined) {
    const compare = sharedModel(parsed.compare);
    if (typeof compare !== 'string' || (compare !== '' && !getTarget(compare)))
      return null;
    state.compare = compare;
  }
  return state;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function stateUrl(
  state: LabState,
  origin: string,
  sampleNumber?: number,
  display?: DisplayGamut,
  presentation = false,
): string {
  const url = new URL('/', origin);
  // A previously imported LUT is private to the workbench unless it is in use.
  const shared = state.target === 'lut' ? state : { ...state, lutHash: '' };
  url.searchParams.set('state', encodeState(shared));
  if (sampleNumber !== undefined)
    url.searchParams.set('sample', String(sampleNumber));
  if (display) url.searchParams.set('display', display);
  if (presentation) url.searchParams.set('mode', 'present');
  return url.href;
}
