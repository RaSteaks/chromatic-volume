import { describe, expect, it } from 'vitest';
import { csvFile } from '../src/csv';
import {
  bayerExperiment,
  bayerRows,
  chromaExperiment,
  chromaRows,
  grayRamp,
  rampRows,
  schemes,
  type RampSettings,
} from '../src/figures/pixel-data';
import { scopeSample } from '../src/figures/scopes';
import { bayerChannel, simulateBayer } from '../src/science/bayer';

describe('Idealized linear RGGB sampling', () => {
  const data = bayerExperiment();
  const simulation = data.simulation;

  it('retains the original sRGB simulation and uses BT.1886 for the video chart', () => {
    const original = simulateBayer(data.signal);
    expect(original.domain).toBe('srgb');
    expect(original.psnr).toBeCloseTo(12.862749770557526, 11);
    expect(simulation.domain).toBe('linear');
    expect(simulation.raw[12][18]).toBeCloseTo(0.8841717865652723, 13);
    expect(original.raw[12][18]).not.toBeCloseTo(simulation.raw[12][18], 4);
  });

  it('preserves every measured channel and measures the full unclipped residual', () => {
    // Independent Colour BT.1886 decode and SciPy normalized mask convolution.
    // The R/B kernel is separable [1,2,1], the G kernel a four-neighbour cross.
    expect(simulation.mse).toBeCloseTo(0.0543142826111031, 13);
    expect(simulation.psnr).toBeCloseTo(12.65085952297735, 11);
    expect(data.amplifiedClips).toBe(188);
    expect(Math.max(...simulation.linearError.flat(2))).toBeCloseTo(
      0.94396820795236,
      12,
    );
    const counts = [0, 0, 0];
    simulation.raw.forEach((row, y) =>
      row.forEach((value, x) => {
        const c = bayerChannel(x, y);
        counts[c]++;
        expect(simulation.sourceLinear[y][x][c]).toBe(value);
        expect(simulation.rebuiltLinear[y][x][c]).toBe(value);
        expect(simulation.linearError[y][x][c]).toBe(0);
      }),
    );
    expect(counts).toEqual([126, 252, 126]);
  });

  it('exports the chosen site, the measured domain and the current preview independently', async () => {
    const selected = 12 * 28 + 18;
    const rows = bayerRows(data, 'mosaic', selected, 'srgb');
    expect(rows).toHaveLength(504);
    expect(rows.filter((r) => r.selected)).toHaveLength(1);
    expect(rows[selected]).toMatchObject({
      x: 18,
      y: 12,
      cfa_channel: 'R',
      selected: true,
      stage: 'mosaic',
      eotf: 'BT.1886',
      preview_gamut: 'srgb',
      preview_r_8bit: 242,
      preview_g_8bit: 0,
      preview_b_8bit: 0,
      abs_error_linear_r: 0,
      amplified_error_clips: 2,
    });
    const error = bayerRows(data, 'error', selected, 'p3')[selected];
    expect(error.psnr_linear_db).toBe(rows[selected].psnr_linear_db);
    expect(error.cfa_linear).toBe(rows[selected].cfa_linear);
    expect(error.abs_error_linear_b).toBeCloseTo(0.8476468999774046, 12);
    expect([
      error.preview_r_8bit,
      error.preview_g_8bit,
      error.preview_b_8bit,
    ]).toEqual([117, 251, 253]);
    const csv = await csvFile(rows).text();
    expect(csv.split('\r\n')).toHaveLength(505);
    expect(csv).toContain('18,12,true,mosaic,BT.709 D65,BT.1886');
  });
});

describe('Rec.709 D65 chroma sampling and reference display', () => {
  // Independent Colour 0.4.4 measurements of the 24×16 test chart:
  // RGB_to_YCbCr → NumPy block means → YCbCr_to_RGB → clip →
  // eotf_BT1886(L_B=0,L_W=100) → RGB_to_XYZ("ITU-R BT.709").
  const expected = [
    { count: 0, peak: 0, mean: 0, above: 0, luma: 0 },
    {
      count: 5,
      peak: 10.43958528263759,
      mean: 0.3917363959196039,
      above: 26,
      luma: 0.0191840454,
    },
    {
      count: 11,
      peak: 11.998895491158816,
      mean: 0.9015088685650006,
      above: 59,
      luma: 0.0181356653,
    },
  ];
  for (const [i, scheme] of schemes.entries()) {
    it(
      'measures ' +
        scheme.name +
        ' in display light before any canvas quantization',
      () => {
        const data = chromaExperiment(scheme, 'srgb');
        const p3 = chromaExperiment(scheme, 'p3');
        for (const stats of [data.stats, p3.stats]) {
          expect(stats.clipped).toBe(expected[i].count);
          expect(stats.worst).toBeCloseTo(expected[i].peak, 11);
          expect(stats.mean).toBeCloseTo(expected[i].mean, 11);
          expect(stats.aboveOneNit).toBe(expected[i].above);
          expect(stats.maxLumaChange).toBeCloseTo(expected[i].luma, 12);
          expect(stats.displayClipped).toBe(0);
        }
        // An ideal 4:4:4 round trip also incurs 8-bit display quantization.
        expect(data.stats.previewError).toBeGreaterThan(0);
        expect(data.pixels[0][0].after.channels).not.toEqual(
          p3.pixels[0][0].after.channels,
        );
        expect(data.pixels[0][0].before.preview).not.toEqual(
          data.pixels[0][0].rgb,
        );
      },
    );
  }

  it('exports the same shared Cb/Cr blocks, clipped pixels and errors as the drawing', async () => {
    const data = chromaExperiment(schemes[2], 'srgb');
    const rows = chromaRows(data);
    expect(rows).toHaveLength(384);
    expect(rows.filter((r) => r.clipped)).toHaveLength(11);
    expect(new Set(rows.map((r) => r.block_y + '/' + r.block_x)).size).toBe(96);
    const sameBlock = [rows[0], rows[1], rows[24], rows[25]];
    expect(new Set(sameBlock.map((r) => r.stored_cr)).size).toBe(1);
    expect(new Set(sameBlock.map((r) => r.stored_y_prime)).size).toBe(4);
    const peak = Math.max(...rows.map((r) => r.abs_error_y_cd_m2));
    expect(peak).toBe(data.stats.worst);
    expect(data.stats.previewError).toBeCloseTo(0.2752648137507663, 11);
    const row = rows.find((r) => r.clipped)!;
    const p = data.pixels[row.y][row.x];
    expect(row.stored_y_prime).toBe(
      scopeSample(p.rgb, 'bt709', 'legal').ycbcr[0],
    );
    expect([
      row.preview_r_8bit,
      row.preview_g_8bit,
      row.preview_b_8bit,
    ]).toEqual(p.after.channels);
    const csv = await csvFile(rows).text();
    expect(csv.split('\r\n')).toHaveLength(385);
    expect(csv).toContain('BT.709 D65,BT.1886,0,100');
  });
});

const narrow: RampSettings = {
  range: [0.2, 0.3],
  codeRange: 'full',
  stretch: false,
};
const full: RampSettings = { range: [0, 1], codeRange: 'full', stretch: false };

describe('Video ramp sampling, contrast and 8-bit preview', () => {
  // Colour 0.4.4 BT.1886 EOTF and sRGB encoding, counting unique 8-bit
  // browser codes. On the neutral axis Display P3 has the same response.
  for (const gamut of ['srgb', 'p3'] as const) {
    it('separates original, sampled and painted levels on ' + gamut, () => {
      const counts = (settings: RampSettings, width = 1920) =>
        ([8, 10] as const).map((bits) => {
          const ramp = grayRamp(settings, bits, width, gamut);
          return [ramp.signalLevels, ramp.sampledLevels, ramp.drawnLevels];
        });
      expect(counts(narrow)).toEqual([
        [27, 27, 27],
        [103, 103, 28],
      ]);
      expect(counts({ ...narrow, stretch: true })).toEqual([
        [27, 27, 27],
        [103, 103, 101],
      ]);
      expect(counts(full)).toEqual([
        [256, 256, 243],
        [1024, 1024, 256],
      ]);
      expect(counts({ ...full, codeRange: 'legal' })).toEqual([
        [220, 220, 210],
        [877, 877, 256],
      ]);
      expect(counts(full, 2)).toEqual([
        [256, 2, 2],
        [1024, 2, 2],
      ]);
    });
  }

  it('quantizes half-code boundaries consistently at different canvas widths', () => {
    // At x=186 of 307 samples, (0.2 + 0.1 × 186 / 306) × 255 = 66.5.
    expect(grayRamp(narrow, 8, 307).samples[186].sourceCode).toBe(67);
    expect(grayRamp(narrow, 10, 331).samples[290].sourceCode).toBe(295);
    const legal = grayRamp({ ...full, codeRange: 'legal' }, 10, 585);
    expect(legal.samples[293].sourceCode).toBe(504);
    // For a BT.1886 signal 155/255 the composite browser code is exactly
    // 1.055 × 155 − 0.055 × 255 = 149.5, even when computed just below it.
    expect(grayRamp(full, 8, 256).samples[155].channels).toEqual([
      150, 150, 150,
    ]);
  });

  it('draws true half-code thresholds in input signal units and keeps contrast out of the curve', () => {
    const plain = grayRamp(narrow, 8, 512);
    const contrast = grayRamp({ ...narrow, stretch: true }, 8, 512);
    expect(plain.points).toEqual(contrast.points);
    expect(plain.points[1]).toEqual([51.5 / 255, 51 / 255]);
    expect(plain.points[2]).toEqual([51.5 / 255, 52 / 255]);
    expect(plain.points.at(-1)?.[0]).toBeCloseTo(0.208, 14);
    expect(plain.samples[0].sourceY).toBeCloseTo(2.101222243523, 10);
    expect(contrast.samples[0].sourceY).toBe(plain.samples[0].sourceY);
    expect(contrast.samples[0].previewY).toBe(0);
    expect(contrast.samples.at(-1)?.previewY).toBeCloseTo(100, 11);
  });

  it('exports one record per backing pixel per depth with the current Legal codes', () => {
    const settings = { ...full, codeRange: 'legal', stretch: true } as const;
    const ramps = ([8, 10] as const).map((bits) =>
      grayRamp(settings, bits, 321, 'p3'),
    );
    const rows = rampRows(ramps);
    expect(rows).toHaveLength(642);
    expect(
      [rows[0], rows[320], rows[321], rows[641]].map((r) => r.source_code),
    ).toEqual([16, 235, 64, 940]);
    expect(rows[321].stretch).toBe(false);
    expect(rows[321].preview_gamut).toBe('p3');
    const ten = rows.filter((r) => r.bits === 10);
    expect(new Set(ten.map((r) => r.source_code)).size).toBe(
      ten[0].sampled_levels,
    );
    expect(new Set(ten.map((r) => r.canvas_8bit)).size).toBe(
      ten[0].canvas_levels,
    );
  });
});
