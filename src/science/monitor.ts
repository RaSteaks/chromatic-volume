import { encodeTransfer } from '../color-management';
import tables from '../data/aces2-monitors.json' with { type: 'json' };
import type { Vec3 } from '../model';
import {
  aces2065FromXyzD65,
  aces2OutputFromAP0,
  aces2Primaries,
  createAces2Output,
} from './aces2';
import {
  bradford,
  D65,
  D65_XY,
  invert,
  multiply,
  primariesMatrix,
  xyToXYZ,
} from './linear';
import { hlgEotf, hlgInverseEotf, pqEncode } from './transfer';

// ‘limit’ selects the ACES rendering gamut. The container primaries and
// transfer function describe the subsequent display encoding transform.
export const monitorPresets = [
  {
    id: 'rec709',
    name: 'BT.709 · BT.1886',
    peak: 100,
    limit: 'BT.709',
    primaries: 'BT.709',
    white: 'D65',
    encoding: 'BT.1886',
  },
  {
    id: 'p3-d65',
    name: 'P3-D65 · Gamma 2.6',
    peak: 100,
    limit: 'P3-D65',
    primaries: 'P3-D65',
    white: 'D65',
    encoding: 'Gamma 2.6',
  },
  {
    id: 'p3-dci',
    name: 'P3-DCI · Gamma 2.6',
    peak: 48,
    limit: 'P3-D65',
    primaries: 'P3-DCI',
    white: 'DCI',
    encoding: 'Gamma 2.6',
  },
  {
    id: 'dci-xyz',
    name: 'DCDM · X′Y′Z′',
    peak: 48,
    limit: 'P3-D65',
    primaries: 'XYZ',
    white: 'D65',
    encoding: 'ST 428-1',
  },
  {
    id: 'pq-1000',
    name: 'BT.2100 PQ · P3-D65 · 1000 nit',
    peak: 1000,
    limit: 'P3-D65',
    primaries: 'BT.2020',
    white: 'D65',
    encoding: 'ST 2084 PQ',
  },
  {
    id: 'pq-4000',
    name: 'BT.2100 PQ · P3-D65 · 4000 nit',
    peak: 4000,
    limit: 'P3-D65',
    primaries: 'BT.2020',
    white: 'D65',
    encoding: 'ST 2084 PQ',
  },
  {
    id: 'hlg-1000',
    name: 'BT.2100 HLG · P3-D65 · 1000 nit',
    peak: 1000,
    limit: 'P3-D65',
    primaries: 'BT.2020',
    white: 'D65',
    encoding: 'HLG',
  },
  {
    id: 'pq-1000-2020',
    name: 'BT.2100 PQ · BT.2020 · 1000 nit',
    peak: 1000,
    limit: 'BT.2020',
    primaries: 'BT.2020',
    white: 'D65',
    encoding: 'ST 2084 PQ',
  },
  {
    id: 'pq-4000-2020',
    name: 'BT.2100 PQ · BT.2020 · 4000 nit',
    peak: 4000,
    limit: 'BT.2020',
    primaries: 'BT.2020',
    white: 'D65',
    encoding: 'ST 2084 PQ',
  },
] as const;
export type MonitorPreset = (typeof monitorPresets)[number];
export type MonitorId = MonitorPreset['id'];

export interface MonitorReading {
  /** Full-range R′G′B′, or X′Y′Z′ for DCDM. No legal-range scaling. */
  signal: Vec3;
  /** Display encoding exceeded the nominal signal range after ACES rendering. */
  signalClipped: boolean;
  /** Actual display tristimulus values, with the native white and Y in cd/m². */
  xyzNits: Vec3;
  nits: number;
  /** Same physical stimulus in linear BT.2020 units, without adapting white. */
  rec2020Nits: Vec3;
  /** Peak-relative SDR preview, in extended sRGB for the browser canvas. */
  preview: Vec3;
}

const presets = Object.fromEntries(
  monitorPresets.map((preset) => [preset.id, preset]),
) as Record<MonitorId, MonitorPreset>;

// The two cinema encodings share the standard SDR render. The Academy's
// P3-D65_48nit_in_XYZ-E_Gamma2pt6 CTL sets the rendering peak to 100 and
// calibrates the projected white to 48 cd/m² during display encoding.
const cusps = tables.gamutCusps;
const p3Sdr = createAces2Output(100, 'P3-D65', cusps['SDR-100nit-P3-D65']);
const p3Hdr = createAces2Output(1000, 'P3-D65', cusps['HDR-1000nit-P3-D65']);
const renderers = {
  rec709: aces2OutputFromAP0,
  'p3-d65': p3Sdr,
  'p3-dci': p3Sdr,
  'dci-xyz': p3Sdr,
  'pq-1000': p3Hdr,
  'pq-4000': createAces2Output(4000, 'P3-D65', cusps['HDR-4000nit-P3-D65']),
  'hlg-1000': p3Hdr,
  'pq-1000-2020': createAces2Output(
    1000,
    'BT.2020',
    cusps['HDR-1000nit-REC2020'],
  ),
  'pq-4000-2020': createAces2Output(
    4000,
    'BT.2020',
    cusps['HDR-4000nit-REC2020'],
  ),
} satisfies Record<MonitorId, (aces: Vec3) => Vec3>;

const dciWhite: [number, number] = [0.314, 0.351];
const DCI = xyToXYZ(dciWhite);
const toXyz = {
  'BT.709': primariesMatrix(aces2Primaries['BT.709'], D65_XY),
  'P3-D65': primariesMatrix(aces2Primaries['P3-D65'], D65_XY),
  'P3-DCI': primariesMatrix(aces2Primaries['P3-D65'], dciWhite),
  'BT.2020': primariesMatrix(aces2Primaries['BT.2020'], D65_XY),
};
const toRec709 = invert(toXyz['BT.709']);
const toRec2020 = invert(toXyz['BT.2020']);
const toDci = invert(toXyz['P3-DCI']);
const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));

/** Scene-relative XYZ D65 → ACES 2.0 rendering → monitor encoding. */
export function renderMonitor(
  xyzD65: Vec3,
  id: MonitorId = 'rec709',
): MonitorReading {
  return renderMonitorFromAP0(aces2065FromXyzD65(xyzD65), id);
}

/** Scene-linear ACES2065-1 → the same monitor transform without another CAT. */
export function renderMonitorFromAP0(
  ap0: Vec3,
  id: MonitorId = 'rec709',
): MonitorReading {
  const preset = presets[id];
  const peak = preset.peak;
  const renderPeak = Math.max(100, peak);
  // OCIO's ACES-OUTPUT built-ins bound the linear limiting RGB after the
  // JMh gamut transform and before the conversion to the encoding gamut.
  const rgb = renderers[id](ap0).map(
    (value) => clamp(value * 100, renderPeak) * (peak / renderPeak),
  ) as Vec3;
  const xyz = multiply(toXyz[preset.limit], rgb);
  const encoded = encodeDisplay(preset, rgb, xyz);
  const xyzNits = encoded.xyzNits;
  const previewXyz =
    preset.white === 'DCI' ? bradford(xyzNits, DCI, D65) : xyzNits;
  const preview = multiply(toRec709, previewXyz).map((v) =>
    encodeTransfer(v / peak, 'srgb'),
  ) as Vec3;
  return {
    ...encoded,
    nits: xyzNits[1],
    rec2020Nits: multiply(toRec2020, xyzNits),
    preview,
  };
}

function encodeDisplay(preset: MonitorPreset, rgb: Vec3, xyz: Vec3) {
  const peak = preset.peak;
  switch (preset.primaries) {
    case 'BT.709':
      return {
        signal: rgb.map((v) =>
          encodeTransfer(v / peak, 'bt1886', 0, peak),
        ) as Vec3,
        signalClipped: false,
        xyzNits: xyz,
      };
    case 'P3-D65':
      return {
        signal: rgb.map((v) => (v / peak) ** (1 / 2.6)) as Vec3,
        signalClipped: false,
        xyzNits: xyz,
      };
    case 'P3-DCI': {
      // OCIO G2.6-P3-DCI-BFD adapts D65 to the projector white. The
      // adaptation can take valid P3-D65 values outside the projector cube.
      const native = multiply(toDci, bradford(xyz, D65, DCI));
      const projected = native.map((v) => clamp(v, peak)) as Vec3;
      return {
        signal: projected.map((v) => (v / peak) ** (1 / 2.6)) as Vec3,
        signalClipped: native.some((v) => v < -1e-10 || v > peak + 1e-10),
        xyzNits: multiply(toXyz['P3-DCI'], projected),
      };
    }
    case 'XYZ':
      // DCDM uses an equal-energy XYZ encoding with D65 creative white.
      return {
        signal: xyz.map((v) => (Math.max(0, v) / 52.37) ** (1 / 2.6)) as Vec3,
        signalClipped: false,
        xyzNits: xyz,
      };
    case 'BT.2020': {
      // A corner of P3 lies slightly outside BT.2020. ACES DisplayEncoding
      // removes negative components before the inverse EOTF.
      const linear =
        preset.limit === 'BT.2020' ? rgb : multiply(toRec2020, xyz);
      const belowBlack = linear.some((v) => v < 0);
      const light = belowBlack
        ? (linear.map((v) => Math.max(0, v)) as Vec3)
        : linear;
      if (preset.encoding === 'ST 2084 PQ') {
        return {
          signal: light.map(pqEncode) as Vec3,
          signalClipped: belowBlack,
          xyzNits: belowBlack ? multiply(toXyz['BT.2020'], light) : xyz,
        };
      }
      // HLG's scene-dependent gain can require code values above 1 even
      // below display peak. Re-evaluate all channels after link clipping.
      const hlg = hlgInverseEotf(light, peak);
      const signalClipped = belowBlack || hlg.some((v) => v > 1);
      const signal = hlg.map((v) => Math.min(1, v)) as Vec3;
      return {
        signal,
        signalClipped,
        xyzNits: signalClipped
          ? multiply(toXyz['BT.2020'], hlgEotf(signal, peak))
          : xyz,
      };
    }
  }
}
