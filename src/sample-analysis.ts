import Color from 'colorjs.io';
import {
  cssColor,
  displayChannels,
  displayGamut,
  displayName,
  inDisplay,
  toDisplay,
} from './display';
import { button, el } from './dom';
import { formatReadout, readoutTable } from './figures/plot';
import {
  applyStage,
  clamp,
  stageDefinition,
  type LabState,
  type Vec3,
} from './model';
import type { Reading } from './presentation';
import { HDR_REFERENCE_WHITE_NITS } from './science/transfer';
import { deltaEITP, inICtCpDomain, rec2020ToICtCp } from './science/ictcp';
import { outsideVisibleStimulus } from './science/chromaticity';
import { xyzToXy } from './science/linear';
import { chromaticityDistance, xyToUvPrime } from './science/spectral';
import { convertColor, getTarget, type ColorTarget } from './targets';

export interface ColorSamples {
  samples: Vec3[];
  sourceXyz: Vec3[];
  outputXyz: Vec3[];
}

// Slices, LUT diagnostics and exports share the decoded XYZ D65 grids.
// Each edit replaces the output array, so old conversions can be collected.
const oklabGrids = new WeakMap<Vec3[], Vec3[]>();
export function oklabSamples(colors: Vec3[]) {
  const cached = oklabGrids.get(colors);
  if (cached) return cached;
  const model = getTarget('oklab')!;
  const grid = colors.map((point) => convertColor(point, model, 'xyz-d65'));
  oklabGrids.set(colors, grid);
  return grid;
}

/** Each array uses the original grid order, even in a filtered view. */
export interface SampleSnapshot extends ColorSamples {
  /** Browser-only colour adapter inputs. No colorimetry is derived from these. */
  sourceColors: Vec3[];
  outputColors: Vec3[];
  selectedPoint: number;
  targetCoordinates: Vec3[];
  stageInputs: Vec3[];
  stageMixed: Vec3[];
  lutInputs: Vec3[];
  lutDecodeInputs: Vec3[];
  visible?: boolean[];
  domainClipped: boolean[];
  outsideDisplay: boolean[];
  conversionLoss: boolean[];
  outsideAppearanceDomain: boolean[];
  appearanceModels: string;
  plot: ColorTarget;
}

/** A near-zero denominator can give matrix roundoff at black an arbitrary
 * hue. Keep the actual XYZ, including extrapolations, but report physical
 * chromaticities only for nonzero stimuli inside the sampled locus. */
function stimulusStatus(xyz: Vec3) {
  if (!xyz.every(Number.isFinite)) return 'invalid';
  if (Math.max(...xyz.map(Math.abs)) <= 1e-12) return 'black';
  // The locus test tolerates small negative XYZ roundoff at black. A
  // nonpositive sum still has no physical chromaticity to normalize.
  if (xyz[0] + xyz[1] + xyz[2] <= 0) return 'outside';
  return outsideVisibleStimulus(xyz) ? 'outside' : 'defined';
}
function measureStimulus(xyz: Vec3) {
  const status = stimulusStatus(xyz);
  const xy = status === 'defined' ? xyzToXy(xyz) : null;
  return { xyz, xy, uv: xy && xyToUvPrime(xy), status };
}

/** Input and decoded output use the same relative XYZ D65 basis, including
 * for LUT mixes. Do not round-trip through a display encoding to measure them. */
export function sampleColorimetry(inputXyz: Vec3, outputXyz: Vec3 | undefined) {
  const input = measureStimulus(inputXyz);
  const output = outputXyz ? measureStimulus(outputXyz) : null;
  const deltaUv =
    input.xy && output?.xy ? chromaticityDistance(input.xy, output.xy) : null;
  return { input, output, deltaUv };
}

export function absoluteBT2020(
  xyz: Vec3,
  white: number = HDR_REFERENCE_WHITE_NITS,
) {
  const linear = Color.Space.get('xyz-d65').to('rec2020-linear', xyz);
  return linear.map((v) => v! * white) as Vec3;
}

/** Raw volume conversions preserve relative Y. For absolute light, resolve
 * each display contract separately. A 100 nit white does not become a
 * 203 nit source just because the other side uses a PQ scale. */
export function sampleReferences(state: LabState) {
  const reference = (id: string, sdrWhite = 100) => {
    if (id === 'rec1886' || id === 'bt1886') return sdrWhite;
    if (
      [
        'rec2100-pq',
        'rec2100-hlg',
        'ictcp-pq',
        'zcam',
        'jzazbz',
        'pq',
        'hlg',
      ].includes(id)
    )
      return HDR_REFERENCE_WHITE_NITS;
    return null;
  };
  const source = reference(state.source);
  const output =
    state.target === 'lut'
      ? reference(state.lutOutput.gamma, state.lutOutput.white)
      : (reference(state.target) ?? source);
  const hdr =
    state.source.startsWith('rec2100-') ||
    (state.target === 'lut'
      ? ['pq', 'hlg'].includes(state.lutOutput.gamma)
      : reference(state.target) === HDR_REFERENCE_WHITE_NITS);
  return { source, output, hdr };
}

function hdrDifference(a: Vec3, b: Vec3, white: number) {
  const first = absoluteBT2020(a, white);
  const second = absoluteBT2020(b, white);
  if (!inICtCpDomain(first) || !inICtCpDomain(second)) return null;
  return deltaEITP(rec2020ToICtCp(first), rec2020ToICtCp(second));
}

/** Use unclipped decoded colours, never the displayed 8-bit swatches. */
function difference(a: Vec3, b: Vec3) {
  for (const xyz of [a, b]) {
    const status = stimulusStatus(xyz);
    if (status === 'invalid' || status === 'outside' || xyz[1] > 1 + 1e-7)
      return null;
  }
  const first = new Color('xyz-d65', a);
  const second = new Color('xyz-d65', b);
  return {
    deltaE2000: first.deltaE2000(second),
    deltaEOK: first.deltaEOK(second),
  };
}

export function sampleDifference(
  state: LabState,
  selected: number,
  data: Pick<SampleSnapshot, 'sourceXyz' | 'outputXyz'>,
) {
  if (state.pinned === null) return null;
  const a = state.pinned - 1;
  const ref = sampleReferences(state);
  return {
    hdr: ref.hdr,
    sourceWhite: ref.source,
    outputWhite: ref.output,
    inputITP:
      ref.hdr && ref.source
        ? hdrDifference(data.sourceXyz[a], data.sourceXyz[selected], ref.source)
        : null,
    outputITP:
      ref.hdr && ref.output && data.outputXyz.length
        ? hdrDifference(data.outputXyz[a], data.outputXyz[selected], ref.output)
        : null,
    input: difference(data.sourceXyz[a], data.sourceXyz[selected]),
    output: data.outputXyz.length
      ? difference(data.outputXyz[a], data.outputXyz[selected])
      : null,
  };
}

function comparisonReadout(
  values: NonNullable<ReturnType<typeof sampleDifference>>,
  pending: boolean,
) {
  const row = (
    name: string,
    delta: typeof values.input,
    itp: number | null,
  ) => [
    name,
    delta ? delta.deltaE2000.toFixed(3) : '—',
    delta ? delta.deltaEOK.toFixed(4) : '—',
    ...(values.hdr ? [itp?.toFixed(3) ?? '—'] : []),
  ];
  return [
    readoutTable(
      ['A ↔ B', 'ΔE₀₀', 'ΔEOK', ...(values.hdr ? ['ΔEITP'] : [])],
      [
        row('输入', values.input, values.inputITP),
        row(pending ? '待配置' : '输出', values.output, values.outputITP),
      ],
    ),
    el(
      'p',
      { class: 'inspector-hint' },
      values.hdr
        ? `ΔEITP 使用 PQ ICtCp。输入与输出的参考白分别为 ${values.sourceWhite ?? '未指定'}、${values.outputWhite ?? '未指定'} cd/m²。未指定或超出 BT.2020 的 0–10000 cd/m² 范围时省略。`
        : '显示裁剪前 · CIELAB D50 / Oklab D65 原单位。按相对白 Y = 1 比较，未作 HDR 感知评价。',
      !values.input || (!pending && !values.output)
        ? '超出可实现色度或相对亮度范围时省略 ΔE₀₀ 和 ΔEOK。'
        : '',
    ),
  ];
}

/** Indices address actual lattice nodes, including the non-unit ACEScc grid. */
function samplePresets(
  state: LabState,
  colors: Vec3[],
  xyz: Vec3[],
  pick: (index: number) => void,
) {
  const n = state.density;
  const r = (n - 1) * n * n;
  const g = (n - 1) * n;
  const b = n - 1;
  const grayStride = n * n + n + 1;
  // The closest sampled neutral is usually not exactly 18% reflective gray.
  const grays = Array.from({ length: n }, (_, i) => {
    const index = i * grayStride;
    const y = xyz[index][1];
    return { index, y };
  });
  const gray = grays.reduce((a, b) =>
    Math.abs(a.y - 0.18) < Math.abs(b.y - 0.18) ? a : b,
  );
  const chips = el('div', {
    class: 'sample-presets',
    role: 'group',
    'aria-label': '源色样',
  });
  for (const [label, index] of [
    ['红', r],
    ['绿', g],
    ['蓝', b],
    ['青', g + b],
    ['品红', r + b],
    ['黄', r + g],
    ['黑', 0],
    ['中灰', gray.index],
    ['白', r + g + b],
  ] as const) {
    const name =
      label === '中灰'
        ? '最接近 18% 的灰阶'
        : label === '白' && state.source.startsWith('rec2100-')
          ? '峰值白'
          : label;
    const chip = button(name, () => pick(index), { class: 'sample-chip' });
    chip.dataset.index = String(index);
    chip.title = name + ' · #' + (index + 1);
    chip.setAttribute('aria-label', name);
    chip.replaceChildren(
      el('i', { style: `background:${cssColor(colors[index])}` }),
    );
    chips.append(chip);
  }
  const group = el(
    'div',
    { class: 'sample-examples' },
    chips,
    el(
      'small',
      {},
      state.source.startsWith('rec2100-')
        ? `中灰取最接近相对 Y = 0.18 的网格点 · ${(gray.y * HDR_REFERENCE_WHITE_NITS).toFixed(2)} cd/m²`
        : `中灰取最接近 18% 的网格点 · Y = ${gray.y.toFixed(4)}`,
    ),
  );
  if (
    state.source === 'srgb' &&
    ['oklab', 'hsv-hexcone', 'hsl-bicone'].includes(state.target)
  ) {
    const compare = button(
      '对照黄与蓝',
      () => {
        state.pinned = r + g + 1;
        pick(b);
      },
      { class: 'button subtle' },
    );
    const readings = el('div', { class: 'primary-readings' });
    for (const [label, i] of [
      ['黄', r + g],
      ['红', r],
      ['蓝', b],
    ] as const) {
      const l = convertColor(xyz[i], getTarget('oklab')!, 'xyz-d65')[0];
      const choice = button(label, () => pick(i), { class: 'segment' });
      choice.append(el('span', { class: 'mono' }, l.toFixed(4)));
      readings.append(choice);
    }
    group.append(
      el('div', { class: 'sample-pair' }, 'Oklab 明度 L', compare),
      readings,
    );
  }
  return group;
}

function format(value: number) {
  return Number.isFinite(value) ? formatReadout(value) : '未定义';
}

function scaleNote(plot: ColorTarget, equalAxes: boolean) {
  if (['hsl', 'hsv', 'hexcone'].includes(plot.kind))
    return `${plot.layout} 图中距离不表示感知色差。`;
  if (!equalAxes) return plot.layout;
  let units = '笛卡尔坐标统一缩放';
  if (['lab', 'lch', 'luv', 'lchuv', 'cam16-ucs'].includes(plot.kind))
    units = '明度与两个笛卡尔色度分量均除以 200';
  if (plot.kind === 'oklab' || plot.kind === 'oklch')
    units = 'L、a、b 均使用原始单位';
  return `等单位轴比例 · ${units}。屏幕投影距离随视角改变。`;
}

/** Keep the controls mounted while picking or scrubbing. Always read the
 * current lattice, since changing the source or density replaces its arrays. */
export function createSampleInspector(
  state: LabState,
  inspector: HTMLElement,
  snapshot: () => SampleSnapshot,
  pick: (index: number) => void,
  measure: (...entries: Reading[]) => void,
) {
  const input = el('input', {
    type: 'number',
    id: 'sample-index',
    min: 1,
    step: 1,
  });
  input.addEventListener('change', () => {
    const value = Number(input.value);
    pick(
      clamp(
        Number.isFinite(value) ? Math.round(value) - 1 : 0,
        0,
        snapshot().samples.length - 1,
      ),
    );
  });
  const sampleNumber = el('output', {
    id: 'sample-number',
    for: 'sample-index',
    class: 'visually-hidden',
  });
  const pin = button('固定为 A', () => {
    const point = snapshot().selectedPoint;
    state.pinned = state.pinned === null ? point + 1 : null;
    pick(point);
  });
  pin.id = 'pin-sample';
  const swap = button(
    '交换',
    () => {
      const original = state.pinned;
      if (original === null) return;
      state.pinned = snapshot().selectedPoint + 1;
      pick(original - 1);
    },
    { class: 'button subtle' },
  );
  swap.id = 'swap-samples';
  const hiddenPoints = el('p', {
    id: 'hidden-points',
    class: 'inspector-hint',
    hidden: true,
  });
  const comparison = el('div', { id: 'sample-comparison', hidden: true });
  const inputValues = el('code', { id: 'input-values' });
  const lutReadout = el('code', { id: 'lut-input-values' });
  const stageValues = el('code', { id: 'stage-values' });
  const coordinateGrid = el('dl', { id: 'coordinate-values' });
  const warning = el('p', {
    id: 'conversion-warning',
    class: 'inspector-hint',
    role: 'status',
    hidden: true,
  });
  const swatches = el('div', {
    id: 'sample-swatches',
    class: 'sample-swatches',
  });
  const displayReadout = el('p', {
    id: 'display-encoding',
    class: 'inspector-hint',
    hidden: true,
  });
  const measurements = el('div', { class: 'stimulus-values' });
  const distance = el('code');
  const colorimetry = el(
    'details',
    { class: 'sample-colorimetry' },
    el('summary', {}, 'CIE XYZ · D65', distance),
    measurements,
    el(
      'p',
      { class: 'inspector-hint' },
      '显示裁剪前，参考白 Y = 1。Δu′v′ 只比较同一样本输入与输出的色度，不含亮度。黑点和不可实现的刺激仅保留 XYZ。',
    ),
  );

  function sampleInspector() {
    const data = snapshot();
    const target = getTarget(state.target);
    input.max = String(data.samples.length);
    return el(
      'section',
      { class: 'coordinate-inspector' },
      el(
        'div',
        { class: 'sample-selector' },
        el('label', { for: 'sample-index' }, '采样点'),
        input,
        sampleNumber,
        pin,
        swap,
      ),
      samplePresets(state, data.sourceColors, data.sourceXyz, pick),
      hiddenPoints,
      comparison,
      el('span', { class: 'eyebrow' }, `源 · ${getTarget(state.source)!.name}`),
      inputValues,
      state.target === 'lut'
        ? el(
            'div',
            {},
            el('span', { class: 'eyebrow' }, 'LUT 输入（DOMAIN 钳制前）'),
            lutReadout,
          )
        : null,
      el(
        'span',
        { class: 'eyebrow', id: 'coordinate-label' },
        state.target === 'lut'
          ? 'LUT 原始输出（100%）'
          : state.target === 'stages'
            ? `输出坐标 · ${getTarget(state.lookSpace)!.name}（当前强度）`
            : `终点坐标 · ${target!.name}`,
      ),
      coordinateGrid,
      state.target === 'stages'
        ? el(
            'div',
            {},
            el(
              'span',
              { class: 'eyebrow' },
              `${stageDefinition(state.selectedStage).name} · ${getTarget(state.lookSpace)!.name} 输入 → 输出（总强度混合前）`,
            ),
            stageValues,
          )
        : null,
      warning,
      swatches,
      displayReadout,
      colorimetry,
    );
  }

  function updateSample() {
    const data = snapshot();
    const note = inspector.querySelector('#plot-scale-note');
    if (note)
      note.textContent = `终点标尺：${scaleNote(data.plot, state.equalAxes)}`;

    // The view mask never renumbers the underlying samples. Convert the shared
    // one-based pin to an array index only at the readout boundary.
    const selected = data.selectedPoint;
    const pinned = state.pinned === null ? null : state.pinned - 1;
    const indices = pinned === null ? [selected] : [pinned, selected];
    const prefix = (i: number) => (pinned === null ? '' : 'AB'[i] + '  ');
    const target = getTarget(state.target);
    {
      const messages: string[] = [];
      const warn = (flags: boolean[], message: string) => {
        const affected = indices.flatMap((point, i) =>
          flags[point] ? ['AB'[i]] : [],
        );
        if (affected.length)
          messages.push(
            pinned === null ? message : affected.join('、') + ' ' + message,
          );
      };
      warn(
        data.outsideAppearanceDomain,
        `${data.appearanceModels} 输入域外。此刺激超出 CIE 1931 2° 物理可实现范围、锥体响应范围或相应的 BT.2020 信号域。所列模型坐标仅供追踪数值外推。`,
      );
      if (state.target === 'lut') {
        const affected = indices.filter(
          (i) => data.lutDecodeInputs[i] !== data.targetCoordinates[i],
        );
        for (const i of affected)
          messages.push(
            `#${i + 1} · ${state.lutOutput.gamma.toUpperCase()} 解码前限幅至 ${data.lutDecodeInputs[i].map(format).join(' / ')}。`,
          );
      }
      if (state.target === 'stages')
        warn(
          data.stageMixed.map((p, i) => p !== data.targetCoordinates[i]),
          '处理结果超出工作空间线性 ±65504，输出已限幅。',
        );
      warn(
        data.conversionLoss,
        '目标转换存在颜色损失，输入与终点解码的相对 XYZ 超出往返容差。',
      );
      warning.hidden = messages.length === 0;
      warning.textContent = messages.join(' ');
    }
    sampleNumber.textContent = `#${selected + 1}`;
    input.value = String(selected + 1);
    for (const chip of inspector.querySelectorAll<HTMLButtonElement>(
      '.sample-chip',
    ))
      chip.setAttribute(
        'aria-pressed',
        String(Number(chip.dataset.index) === selected),
      );
    pin.textContent = pinned === null ? '固定为 A' : '取消固定';
    swap.hidden = pinned === null;
    comparison.hidden = pinned === null;
    if (pinned !== null) {
      const delta = sampleDifference(state, selected, data)!;
      const sampleReading = (i: number, label: string): Reading => [
        label + (data.visible?.[i] === false ? ' · 已隐藏' : ' · 输入'),
        '#' + (i + 1),
        cssColor(data.sourceColors[i]),
      ];
      measure(
        sampleReading(pinned, 'A'),
        sampleReading(selected, 'B'),
        delta.hdr
          ? ['ΔEITP · 输入', delta.inputITP?.toFixed(3) ?? '—']
          : ['ΔE₀₀ · 输入', delta.input?.deltaE2000.toFixed(3) ?? '—'],
        delta.hdr
          ? ['ΔEITP · 输出', delta.outputITP?.toFixed(3) ?? '—']
          : ['ΔE₀₀ · 输出', delta.output?.deltaE2000.toFixed(3) ?? '—'],
      );
      comparison.replaceChildren(
        el(
          'div',
          { class: 'pair-head' },
          ...indices.map((point, i) =>
            el(
              'span',
              {},
              el('i', {
                style: `background:${cssColor(data.sourceColors[point])}`,
              }),
              `${'AB'[i]} · #${point + 1}`,
            ),
          ),
        ),
        pinned === selected
          ? el(
              'p',
              { class: 'inspector-hint' },
              '已固定 A。点选另一色样作为 B。',
            )
          : '',
        ...comparisonReadout(delta, !data.outputColors.length),
      );
    }

    const omitted = indices.filter((i) => data.visible?.[i] === false);
    hiddenPoints.hidden = !omitted.length;
    hiddenPoints.textContent = omitted.length
      ? `当前筛选隐藏了 ${[...new Set(omitted)].map((i) => '#' + (i + 1)).join('、')}，读数仍保留。`
      : '';
    const triplets = (points: Vec3[]) =>
      indices
        .map((point, i) => prefix(i) + points[point].map(format).join(' / '))
        .join('\n');
    inputValues.textContent = triplets(data.samples);
    if (state.target === 'lut')
      lutReadout.textContent = data.lutInputs.length
        ? triplets(data.lutInputs)
        : '待配置';
    if (state.target === 'stages') {
      let values = indices.map((point) => data.stageInputs[point]);
      for (const stage of state.stages) {
        const next = values.map((rgb) => applyStage(rgb, stage));
        if (stage.id === state.selectedStage) {
          stageValues.textContent = values
            .map(
              (rgb, i) =>
                `${prefix(i)}${rgb.map(format).join(' / ')} → ${next[i].map(format).join(' / ')}`,
            )
            .join('\n');
          break;
        }
        values = next;
      }
    }

    const measurement = sampleColorimetry(
      data.sourceXyz[selected],
      data.outputXyz[selected],
    );
    distance.textContent = `Δu′v′ ${measurement.deltaUv?.toFixed(5) ?? '—'}`;
    const values = (value: typeof measurement.output) => {
      if (!value) return Array<string>(7).fill('—');
      return [
        ...value.xyz.map(format),
        ...[value.xy, value.uv].flatMap((pair) =>
          pair ? pair.map(format) : ['—', '—'],
        ),
      ];
    };
    const before = values(measurement.input);
    const after = values(measurement.output);
    measurements.replaceChildren(
      readoutTable(
        [
          `${prefix(indices.length - 1)}#${selected + 1}`,
          '输入',
          measurement.output ? '输出' : '待配置',
        ],
        ['X', 'Y', 'Z', 'x', 'y', 'u′', 'v′'].map((label, i) => [
          label,
          before[i],
          after[i],
        ]),
      ),
    );
    const ref = sampleReferences(state);
    if (ref.source || ref.output) {
      const nits = (v: typeof measurement.output, white: number | null) =>
        v && white && v.xyz[1] >= 0 ? formatReadout(v.xyz[1] * white, 3) : '—';
      measurements.append(
        readoutTable(
          ['cd/m²', '输入', '输出'],
          [
            ['Y = 1', String(ref.source ?? '—'), String(ref.output ?? '—')],
            [
              '样本 Y',
              nits(measurement.input, ref.source),
              nits(measurement.output, ref.output),
            ],
          ],
        ),
      );
    }
    swatches.replaceChildren(
      ...[
        { label: '输入色样', rgb: data.sourceColors[selected], y: before[1] },
        {
          label: target ? '目标解码色样' : '输出色样（当前强度）',
          rgb: data.outputColors[selected],
          y: after[1],
        },
      ].map(({ label, rgb, y }) =>
        el(
          'div',
          {},
          el('span', {}, pinned === null ? label : 'B · ' + label),
          el('div', {
            class: 'flat-swatch',
            style: rgb ? `background:${cssColor(rgb)}` : '',
          }),
          el('code', {}, `Y ${y}`),
          el(
            'small',
            {},
            !rgb
              ? '待配置'
              : inDisplay(rgb, displayGamut, 1e-7)
                ? `${displayName} 显示范围内`
                : `超出 ${displayName} 显示范围 · 已裁剪`,
          ),
        ),
      ),
    );
    const rgb = data.outputColors[selected];
    displayReadout.hidden =
      !rgb || !rgb.every(Number.isFinite) || inDisplay(rgb, displayGamut, 1e-7);
    displayReadout.textContent = displayReadout.hidden
      ? ''
      : `输出色样 · ${displayName} 裁剪前 ${toDisplay(rgb).map(format).join(' / ')} → 8-bit ${displayChannels(rgb).join(' / ')}`;

    const labels =
      target?.channels ??
      (state.target === 'stages'
        ? getTarget(state.lookSpace)!.channels
        : ['R', 'G', 'B']);
    if (pinned === null) {
      const coords = data.targetCoordinates[selected];
      const name =
        data.visible?.[selected] === false
          ? '已隐藏'
          : data.outsideAppearanceDomain[selected]
            ? '输入域外'
            : state.target === 'lut'
              ? 'LUT 原始值'
              : '采样点';
      measure(
        [name, '#' + (selected + 1), cssColor(data.sourceColors[selected])],
        ...labels.map((label, i): Reading => [
          label,
          coords ? format(coords[i]) : '—',
        ]),
      );
    }
    coordinateGrid.classList.toggle('paired', pinned !== null);
    coordinateGrid.replaceChildren(
      ...(pinned === null
        ? []
        : [
            el(
              'div',
              { class: 'pair-columns' },
              el('dt', {}, '通道'),
              el('dd', {}, 'A'),
              el('dd', {}, 'B'),
            ),
          ]),
      ...labels.map((label, index) =>
        el(
          'div',
          {},
          el('dt', {}, label),
          ...indices.map((point) => {
            const coords = data.targetCoordinates[point];
            return el('dd', {}, coords ? format(coords[index]) : '—');
          }),
        ),
      ),
    );
  }

  return { sampleInspector, updateSample };
}

export function conversionEvidence(state: LabState) {
  const kind = getTarget(state.target)!.kind;
  const rows: [string, string][] = [
    [
      '运行检查',
      '逐点比对源与解码后的相对 XYZ。任一分量绝对差超过 10⁻⁷ 或读数无效，计入转换损失。',
    ],
  ];
  // Historical fixtures establish a scope, not an accuracy guarantee for a new experiment.
  if (['oklab', 'oklch', 'lab', 'lch', 'xyz'].includes(kind)) {
    rows.push([
      '独立对照',
      'Colour 0.4.4 · 2,880 组 XYZ、Oklab 与 CIELAB 转换。历史最大绝对差为 Oklab 8.33×10⁻¹⁶、CIELAB 1.14×10⁻¹³、XYZ 解码 7.94×10⁻⁶。仅适用于参考样本与相应分量。',
    ]);
  } else if (state.target === 'acescc') {
    rows.push([
      '负码值',
      '筛选检查 ACEScc 编码值。线性黑点的编码约为 −0.3584，暗部出现负码值可以是正常的。是否损失颜色请查看 XYZ 往返结果。',
    ]);
  } else if (kind === 'hexcone' || state.target === 'ycbcr709') {
    rows.push([
      '性质验证',
      '在参考 sRGB 样本上核对原色位置及往返，RGB 分量容差 10⁻¹²。',
    ]);
  } else if (kind === 'jzazbz' || kind === 'zcam') {
    rows.push([
      '独立对照',
      'Colour 0.4.4 · 白 203 cd/m²，参考样本前向分量容差 10⁻⁶。输入域外的外推点单列。',
    ]);
  } else if (kind === 'cam16-ucs' || kind === 'ictcp-pq') {
    rows.push([
      '独立对照',
      kind === 'cam16-ucs'
        ? 'Colour 0.4.4 · CAM16-UCS，平均环绕，D65、Yb = 20、LA = 4.07 cd/m²。'
        : 'Colour 0.4.4 · 95 组线性 BT.2020 信号。ΔEITP 使用 720 倍欧氏距离，Cₜ 分量减半。',
    ]);
  } else if (kind === 'lms' || kind === 'ipt') {
    rows.push([
      '独立对照',
      'Colour 0.4.4 · IPT / HPE LMS 参考值，分量容差 10⁻¹²。',
    ]);
  } else {
    rows.push([
      '适用范围',
      '往返检查衡量颜色能否还原。它不检验每个中间坐标与外部实现的差异。',
    ]);
  }
  if (state.overlayOptimal)
    rows.push([
      '最优色',
      '等能光源 E、5 nm 反射率积分，Bradford 到 D65。线圈为九层切片，未覆盖完整边界。',
    ]);
  if (state.overlayPointer)
    rows.push([
      'Pointer',
      'Pointer (1980) · SC 白点下的 576 个表值经 Bradford 适配到 D65。',
    ]);
  return el(
    'dl',
    { class: 'figure-provenance' },
    ...rows.flatMap(([key, value]) => [el('dt', {}, key), el('dd', {}, value)]),
  );
}
