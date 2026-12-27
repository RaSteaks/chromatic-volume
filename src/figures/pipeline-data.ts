import type { CsvRow } from '../csv';
import { displayChannels, displayGamut, inDisplay } from '../display';
import type { Vec3 } from '../model';
import { monitorPresets, type MonitorId } from '../science/monitor';
import {
  alternateSpace,
  cameras,
  type PipelineSample,
  type PipelineState,
  type PipelineView,
} from '../science/pipeline';
import { xyzToXy, xyToUvPrime } from '../science/linear';
import { roundVideoCode } from '../science/ycbcr';
import { frameHeight, frameWidth, patchType } from '../science/test-frame';
import { analyzeScope, scopeSample } from './scopes';

export const displayY = (value: number) => value.toFixed(value < 1 ? 4 : 2);
export const monitorInfo = (id: MonitorId) =>
  monitorPresets.find((m) => m.id === id)!;

/** A cinema master has no BT.709/2020 non-constant-luminance Y′CbCr.
 * Use its own component codes in the plot, the inspector and the CSV. */
export function outputFormat(
  id: MonitorId,
  videoRange: PipelineState['range'],
) {
  const primary = monitorInfo(id).primaries;
  const matrix =
    primary === 'BT.2020' ? 'bt2020' : primary === 'BT.709' ? 'bt709' : null;
  return {
    matrix,
    bits: primary === 'XYZ' ? 12 : 10,
    channels: primary === 'XYZ' ? ['X′', 'Y′', 'Z′'] : ['R′', 'G′', 'B′'],
    range: matrix ? videoRange : 'full',
  } as const;
}
export function channelCodes(
  signal: Vec3,
  format: ReturnType<typeof outputFormat>,
) {
  if (format.matrix)
    return scopeSample(signal, format.matrix, format.range).rgbCode;
  return signal.map((v) => roundVideoCode(v * (2 ** format.bits - 1))) as Vec3;
}
export function displayChromaticity(xyz: Vec3) {
  // Monitor tristimuli already describe native display light. Keep the
  // actual projector white and leave zero-energy chromaticity undefined.
  if (xyz[1] <= 1e-12) return null;
  const xy = xyzToXy(xyz);
  return { xy, uv: xyToUvPrime(xy) };
}
export function signalFrame(
  samples: PipelineSample[],
  settings: PipelineState,
) {
  const format = outputFormat(settings.monitor, settings.range);
  const scope = format.matrix
    ? analyzeScope(
        samples.map((sample) => sample.a.signal),
        frameWidth,
        frameHeight,
        format.matrix,
        format.range,
      )
    : null;
  const codes = scope
    ? scope.pixels.map((p) => p.rgbCode)
    : samples.map(({ a }) => channelCodes(a.signal, format));
  return { samples, ...format, codes, scope };
}
export type SignalFrame = ReturnType<typeof signalFrame>;

export type ExportExtent = 'frame' | 'scanline' | 'point';
export function pipelineRows(
  data: SignalFrame,
  view: PipelineView,
  settings: PipelineState,
  replay: string,
  extent: ExportExtent = 'frame',
): CsvRow[] {
  const camera = cameras.find((c) => c.id === settings.camera)!;
  const monitor = monitorInfo(settings.monitor);
  const bId = view === 'monitor' ? settings.reference : settings.monitor;
  const reference = monitorInfo(bId);
  const bFormat = outputFormat(bId, settings.range);
  const span = { frame: data.samples.length, scanline: frameWidth, point: 1 }[
    extent
  ];
  const start =
    extent === 'frame' ? 0 : Math.floor(settings.selected / span) * span;
  return data.samples.slice(start, start + span).map((s, offset) => {
    const i = start + offset;
    const video = data.scope?.pixels[i];
    const row: CsvRow = {
      view,
      replay_url: offset === 0 ? replay : null,
      extent,
      width_px: frameWidth,
      height_px: frameHeight,
      x: i % frameWidth,
      y: Math.floor(i / frameWidth),
      selected: i === settings.selected,
      stimulus: patchType(i),
      manual_patch: patchType(i) === 'probe' && !!settings.probe,
      camera_gamut: camera.gamut,
      camera_transfer: camera.gamma,
      log_outside_0_1: s.logOutside,
      exposure_ev: settings.exposure,
      work_space: settings.work,
      contrast: settings.contrast,
      saturation: settings.saturation,
      monitor: monitor.id,
      limiting_gamut: monitor.limit,
      white: monitor.white,
      peak_cd_m2: monitor.peak,
      encoding: monitor.encoding,
      signal_clipped: s.a.signalClipped,
      y_cd_m2: s.a.nits,
      signal_bits: data.bits,
      code_range: data.range,
      matrix: data.scope?.matrix ?? null,
      scope:
        view === 'monitor'
          ? data.scope
            ? settings.scope
            : 'components'
          : null,
      preview_gamut: displayGamut,
      preview_clipped: !inDisplay(s.a.preview),
    };
    const add = (
      prefix: string,
      values: Vec3 | number[] | null | undefined,
      labels = 'rgb',
    ) => {
      [...labels].forEach((label, axis) => {
        row[prefix + '_' + label] = values?.[axis] ?? null;
      });
    };
    add('camera_log', s.log);
    add('decoded_d65', s.decoded, 'XYZ');
    add('exposed_d65', s.exposed, 'XYZ');
    add('work_input', s.work.input);
    row.work_limited = s.work.limited;
    add('work_raw', s.work.raw);
    add('work_output', s.work.output);
    add('aces2065_1', s.work.ap0);
    const names = monitor.id === 'dci-xyz' ? 'XYZ' : 'rgb';
    add('signal', s.a.signal, names);
    add('code', data.codes[i], names);
    const chromaticity = (prefix: string, xyz: Vec3) => {
      const c = displayChromaticity(xyz);
      row[prefix + 'x'] = c?.xy[0] ?? null;
      row[prefix + 'y'] = c?.xy[1] ?? null;
      row[prefix + 'u_prime'] = c?.uv[0] ?? null;
      row[prefix + 'v_prime'] = c?.uv[1] ?? null;
    };
    add('display_cd_m2', s.a.xyzNits, 'XYZ');
    chromaticity('display_', s.a.xyzNits);
    add('linear_bt2020_cd_m2', s.a.rec2020Nits);
    add('preview_8bit', displayChannels(s.a.preview));
    for (const [index, channel] of ['y_prime', 'cb', 'cr'].entries()) {
      row[channel] = video?.ycbcr[index] ?? null;
      row[channel + '_code'] = video?.ycbcrCode[index] ?? null;
    }
    for (const [k, key] of ['i', 'ct', 'cp'].entries()) {
      row['ictcp_' + key] = s.a.ictcp?.[k] ?? null;
      if (s.b) row['b_ictcp_' + key] = s.b.ictcp?.[k] ?? null;
    }
    if (s.b) {
      row.b_work_space =
        view === 'workspace' ? alternateSpace(settings.work) : settings.work;
      row.b_monitor = bId;
      row.b_limiting_gamut = reference.limit;
      row.b_white = reference.white;
      row.b_peak_cd_m2 = reference.peak;
      row.b_encoding = reference.encoding;
      row.b_signal_clipped = s.b.signalClipped;
      row.b_preview_clipped = !inDisplay(s.b.preview);
      row.b_y_cd_m2 = s.b.nits;
      add('b_work_input', s.other.input);
      row.b_work_limited = s.other.limited;
      add('b_work_raw', s.other.raw);
      add('b_work_output', s.other.output);
      add('b_aces2065_1', s.other.ap0);
      const bNames = bId === 'dci-xyz' ? 'XYZ' : 'rgb';
      row.b_signal_bits = bFormat.bits;
      row.b_code_range = bFormat.range;
      add('b_signal', s.b.signal, bNames);
      add('b_code', channelCodes(s.b.signal, bFormat), bNames);
      chromaticity('b_display_', s.b.xyzNits);
      add('b_display_cd_m2', s.b.xyzNits, 'XYZ');
      add('b_linear_bt2020_cd_m2', s.b.rec2020Nits);
      add('b_preview_8bit', displayChannels(s.b.preview));
      row.delta_e_itp = s.delta;
    }
    return row;
  });
}
