import { cssColor, displayName, inDisplay } from '../display';
import { el } from '../dom';
import type { Vec3 } from '../model';
import {
  alternateSpace,
  type PipelineState,
  type PipelineView,
} from '../science/pipeline';
import { frameWidth, patchColumn, patchType } from '../science/test-frame';
import type { FigureContext } from './page';
import {
  channelCodes,
  displayChromaticity,
  displayY,
  monitorInfo,
  outputFormat,
  type SignalFrame,
} from './pipeline-data';
import { workName } from './pipeline-plot';
import { formatReadout, rangeLabel, readoutTable } from './plot';

const decimal = (v: number) => formatReadout(v, 4);
const triplet = (v: Vec3 | null) => v?.map(decimal) ?? ['—', '—', '—'];

export function pipelineReadings(
  panel: HTMLElement,
  measure: FigureContext['measure'],
  view: PipelineView,
  settings: PipelineState,
  data: SignalFrame,
) {
  const i = settings.selected;
  const sample = data.samples[i];
  const video = data.scope?.pixels[i];
  const { a, b } = sample;
  const otherId = view === 'monitor' ? settings.reference : settings.monitor;
  const monitor = monitorInfo(settings.monitor);
  const delta = sample.delta === null ? '—' : formatReadout(sample.delta, 3);
  const position = `${i % frameWidth}, ${Math.floor(i / frameWidth)}`;
  const spot = {
    studio: '高光与渐变',
    colour: '彩色色块',
    probe: settings.probe ? '自定 Log 色块' : '暖色色块',
    wedge:
      patchColumn(i) === 6
        ? '18% 灰'
        : formatReadout(patchColumn(i) - 6, 0, true) + ' EV',
  }[patchType(i)];
  const display = 'cd/m²';
  if (b) {
    measure(
      [spot + ' · x, y', position],
      ['A · ' + display, displayY(a.nits), cssColor(a.preview)],
      ['B · ' + display, displayY(b.nits), cssColor(b.preview)],
      ['ΔEITP', delta],
    );
  } else {
    measure(
      [spot + ' · 相对 Y', decimal(sample.decoded[1]), cssColor(a.preview)],
      ['摄影机 G′', decimal(sample.log[1])],
      ['调色后 G', decimal(sample.work.output[1])],
      ['输出 · ' + display, displayY(a.nits)],
    );
  }
  const hint = (text: string) => el('p', { class: 'inspector-hint' }, text);
  const metric = (name: string, text: string, swatch: Vec3) =>
    el(
      'div',
      {},
      el(
        'span',
        {},
        el('i', { style: 'background:' + cssColor(swatch) }),
        name,
      ),
      el('strong', {}, text),
    );
  const step = el(
    'div',
    { class: 'film-point' },
    el('strong', {}, spot),
    el('code', {}, 'x, y  ·  ' + position),
  );
  const metrics = el(
    'div',
    { class: 'film-levels' },
    metric(b ? 'A · cd/m²' : 'Y · cd/m²', displayY(a.nits), a.preview),
    b
      ? metric('B · cd/m²', displayY(b.nits), b.preview)
      : el(
          'div',
          {},
          el('span', {}, '输入相对 Y'),
          el('strong', {}, decimal(sample.decoded[1])),
        ),
    b ? el('div', {}, el('span', {}, 'ΔEITP'), el('strong', {}, delta)) : null,
  );
  const codes = readoutTable(
    ['信号', 'R', 'G', 'B'],
    [
      ['摄影机', ...triplet(sample.log)],
      [
        view === 'workspace' ? 'A 调色前' : '调色前',
        ...triplet(sample.work.input),
      ],
      [
        view === 'workspace' ? 'A 调色后' : '调色后',
        ...triplet(sample.work.output),
      ],
      ...(view === 'workspace'
        ? [
            ['B 调色前', ...triplet(sample.other.input)],
            ['B 调色后', ...triplet(sample.other.output)],
          ]
        : []),
      [view === 'workspace' ? 'A AP0' : 'AP0', ...triplet(sample.work.ap0)],
      ...(view === 'workspace'
        ? [['B AP0', ...triplet(sample.other.ap0)]]
        : []),
    ],
  );
  const primary = readoutTable(
    [b ? '输出 A' : '输出', ...data.channels],
    [
      ['归一值', ...triplet(a.signal)],
      [data.bits + '-bit', ...data.codes[i].map(String)],
    ],
  );
  const warnings = [
    sample.logOutside && '摄影机码值超出 0–1，已保留外推值。',
    (sample.work.limited || sample.other.limited) &&
      '调色结果超出线性 ±65504，已按半精度幅度范围限幅。CSV 保留原始码值。',
    a.signalClipped && 'A 的显示编码已限幅。',
    b?.signalClipped && 'B 的显示编码已限幅。',
    (!inDisplay(a.preview) || (b && !inDisplay(b.preview))) &&
      `色样超出 ${displayName}，仅网页预览裁剪。`,
    (!a.ictcp || (b && !b.ictcp)) &&
      '超出 BT.2020 绝对信号域，省略相应 ICtCp 与色差。',
  ]
    .filter(Boolean)
    .join('');
  const info = (id: PipelineState['monitor']) => {
    const output = monitorInfo(id);
    return `${output.primaries} · ${output.encoding} · ${output.peak} nit · ${output.white} 白 · ${output.limit} 限色域`;
  };
  const rows = [
    step,
    metrics,
    codes,
    hint(
      `${view === 'workspace' ? 'A · ' : ''}${workName(settings.work)}` +
        (view === 'workspace'
          ? `　B · ${workName(alternateSpace(settings.work))}`
          : '') +
        `　曝光后 Y = ${decimal(sample.exposed[1])}`,
    ),
    primary,
    hint(info(monitor.id) + ' · ' + rangeLabel(data.bits, data.range)),
  ];
  if (video && view === 'monitor')
    rows.push(
      readoutTable(
        ['A · 4:4:4', 'Y′', 'Cb', 'Cr'],
        [
          ['浮点', ...triplet(video.ycbcr)],
          ['10-bit', ...video.ycbcrCode.map(String)],
        ],
      ),
    );
  if (b) {
    const format = outputFormat(otherId, settings.range);
    rows.push(
      readoutTable(
        ['输出 B', ...format.channels],
        [
          ['归一值', ...triplet(b.signal)],
          [format.bits + '-bit', ...channelCodes(b.signal, format).map(String)],
        ],
      ),
    );
    if (view === 'monitor')
      rows.push(
        hint(info(otherId) + ' · ' + rangeLabel(format.bits, format.range)),
      );
    rows.push(
      readoutTable(
        ['PQ', 'I', 'Cₜ', 'Cₚ'],
        [
          ['A', ...triplet(a.ictcp)],
          ['B', ...triplet(b.ictcp)],
        ],
      ),
    );
  }
  if (warnings) rows.push(el('p', { class: 'film-alert' }, warnings));
  const xyz = b ? [a.xyzNits, b.xyzNits] : [a.xyzNits];
  const columns = xyz.map((v) => {
    const c = displayChromaticity(v);
    return [
      ...triplet(v),
      ...(c
        ? [...c.xy, ...c.uv].map((x) => formatReadout(x, 5))
        : ['—', '—', '—', '—']),
    ];
  });
  const details =
    panel.querySelector('details') ??
    el(
      'details',
      { class: 'source-details film-colorimetry' },
      el('summary', {}, '显示光 · XYZ 与色度'),
      hint(
        'Y 单位为 cd/m²。xy 采用 CIE 1931，u′v′ 采用 CIE 1976。黑点色度留空。',
      ),
    );
  const table = readoutTable(
    ['原生白点', ...(b ? ['A', 'B'] : ['输出'])],
    ['X', 'Y', 'Z', 'x', 'y', 'u′', 'v′'].map((name, i) => [
      name,
      ...columns.map((col) => col[i]),
    ]),
  );
  details.querySelector('.readout-grid')?.remove();
  details.append(table);
  panel.replaceChildren(...rows, details);
}
