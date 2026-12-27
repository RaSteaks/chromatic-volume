import './pipeline.css';
import { bindCanvasPointer } from '../canvas-input';
import { button, el, slider } from '../dom';
import { clamp, type Vec3 } from '../model';
import { monitorPresets } from '../science/monitor';
import {
  cameras,
  decodePipeline,
  initialPipeline,
  renderTestFrame,
  workspaces,
  type PipelineState,
  type PipelineView,
} from '../science/pipeline';
import {
  frameHeight,
  frameWidth,
  grayIndex,
  patchIndex,
  patchWidth,
} from '../science/test-frame';
import type { FigureContext, FigureDef, FigureGroup, Provenance } from './page';
import {
  monitorInfo,
  pipelineRows,
  signalFrame,
  type ExportExtent,
} from './pipeline-data';
import {
  drawPipeline,
  imageSampleAt,
  previewImages,
  workName,
} from './pipeline-plot';
import { pipelineReadings } from './pipeline-readings';
import {
  createCanvas,
  formatReadout,
  rangeLabel,
  segmented,
  select,
  step,
} from './plot';

const evidence: Provenance = {
  method: '独立数值对照',
  verification:
    '摄影机曲线与工作空间对照 Colour 和厂商规范。ACES 2.0 对照 OpenColorIO 2.6，HLG 暗部使用 BT.2100 参考显示公式。ICtCp 与 ΔEITP 对照 Colour 0.4.4。',
  data: `合成 D65 测试信号 · ${frameWidth} × ${frameHeight} · 线性 BT.2020 基色`,
  domain:
    '从浮点摄影机 Log 解码到场景光，曝光乘以 2 的 EV 次幂。工作空间内以 18% 灰为对比度支点，饱和度缩放各通道与均值的差。解码到 AP0 后进入 ACES 2.0 输出变换。',
  approximation:
    '场景按矩阵和曲线编码，未模拟传感器、噪声、机内裁剪或专用 IDT。调色算子为教学模型，工作空间解码限制在线性 ±65504，不模拟半精度舍入。网页仅作峰值归一的 SDR 预览。',
  reference: 'ACES 2.0 · ITU-R BT.1886 / BT.2100 / BT.2124 · SMPTE ST 428-1',
  links: [
    {
      label: 'DaVinci Wide Gamut / Intermediate',
      href: 'https://documents.blackmagicdesign.com/InformationNotes/DaVinci_Resolve_17_Wide_Gamut_Intermediate.pdf',
    },
    {
      label: 'ACEScct',
      href: 'https://docs.acescentral.com/encodings/acescct/',
    },
    {
      label: 'ACES 输出参数',
      href: 'https://docs.acescentral.com/system-components/output-transforms/parameters/',
    },
    {
      label: 'ITU-R BT.2100',
      href: 'https://www.itu.int/rec/R-REC-BT.2100/en',
    },
    {
      label: 'ITU-R BT.2124',
      href: 'https://www.itu.int/rec/R-REC-BT.2124/en',
    },
  ],
};

function figure(
  id: PipelineView,
  conditions: string,
  reading: string,
  highlight: string,
): FigureDef {
  return {
    id,
    conditions,
    reading,
    highlight,
    provenance: evidence,
    grade: 'illustrative',
    mount: (context) => mountPipeline(context, id),
  };
}
export const groups: FigureGroup[] = [
  {
    figures: [
      figure(
        'pipeline',
        'D65 合成测试画面 · 18% 灰 ±6 EV · ACES 2.0 · 峰值归一 SDR 预览',
        '点击画面取样。下图沿灰阶对照摄影机、调色后与监看信号的归一化码值。',
        '同一块灰在 LogC4 和 S-Log3 中的码值不同，解码后应回到同一相对亮度。切换到「DWG 与 ACEScct 对照」继续跟踪这一点。曝光补偿作用于解码后的场景光，摄影机原始码值保持不变。',
      ),
      figure(
        'workspace',
        '相同摄影机与监看 · 18% 灰支点 · ACES 2.0 · 峰值归一 SDR 预览',
        '两幅图只改变工作空间。调节饱和度或对比度，下图跟踪白线所在行的 G 码值。',
        '中性设置下，两个工作空间的码值可以不同，解码后的画面应当一致。提高饱和度，选取蓝色色块比较 ΔEITP。数值差异反映同一算子在不同基色与编码中的结果。',
      ),
      figure(
        'monitor',
        'ACES 2.0 · 显示光 Y 以 cd/m² 计 · 各自峰值归一的 SDR 预览',
        '对照两种交付条件。示波器读取 A 的原生信号，点击任一画面可定位同一像素。',
        '切换 Legal 与 Full 会改变输出码值，画面亮度保持不变。ΔEITP 来自绝对显示光，包含两端实际亮度与白点的差异，不能直接用作不同母版的合格阈值。影院输出按原生通道显示。',
      ),
    ],
  },
];

function mountPipeline(context: FigureContext, view: PipelineView) {
  const { host, controls, readout, measure } = context;
  const restored = decodePipeline(
    new URLSearchParams(location.search).get('pipe'),
  );
  const settings = restored ?? initialPipeline();
  let frame = signalFrame(renderTestFrame(settings, view), settings);
  let images = previewImages(frame, view);
  const panel = el('div', { class: 'film-readings' });
  const path = el('div', { class: 'film-path' });
  const plot = el('div', { class: 'film-plot' });
  const stage = el('div', { class: 'film-stage' }, path, plot);
  host.append(stage);
  const chart = createCanvas(
    plot,
    (ctx, w, h) => {
      drawPipeline(ctx, w, h, view, settings, frame, images);
    },
    '合成场景与信号图。点选画面取样，方向键移动，Home 返回 18% 灰。',
  );
  const canvas = chart.canvas;
  canvas.tabIndex = 0;
  canvas.dataset.probe = '';
  const actions = el('div', { class: 'film-actions' });
  controls.append(actions);
  const warning = el(
    'p',
    { class: 'film-alert', hidden: !!restored, role: 'alert' },
    '链接中的参数无效，已恢复默认监看条件。',
  );
  readout.append(warning, panel);

  const replay = () => {
    const url = new URL(location.href);
    url.searchParams.set('fig', view);
    url.searchParams.set('pipe', JSON.stringify(settings));
    return url;
  };
  // Throttle replaceState during pointer drags. Ordinary links carry the
  // same state so a new tab, refresh or topic step resumes the selected pixel.
  let pending = 0;
  function sync() {
    window.clearTimeout(pending);
    pending = 0;
    const url = replay();
    history.replaceState(history.state, '', url);
    const value = url.searchParams.get('pipe')!;
    for (const a of document.querySelectorAll<HTMLAnchorElement>(
      '.stage-tab, .figure-link, .figure-reference, .topic-actions a',
    )) {
      const next = new URL(a.href);
      next.searchParams.set('pipe', value);
      a.setAttribute('href', next.pathname + next.search + next.hash);
    }
  }
  const update = (
    change: 'sample' | 'scope' | 'range' | 'image' | 'initial',
  ) => {
    if (change === 'image') {
      frame = signalFrame(renderTestFrame(settings, view), settings);
      images = previewImages(frame, view);
    } else if (change === 'range') frame = signalFrame(frame.samples, settings);
    if (change !== 'initial') {
      warning.hidden = true;
      if (!pending) pending = window.setTimeout(sync, 140);
    }
    stage.toggleAttribute(
      'data-vectorscope',
      view === 'monitor' && !!frame.scope && settings.scope === 'vectorscope',
    );
    pipelineReadings(panel, measure, view, settings, frame);
    chart.redraw();
  };
  function pick(index: number) {
    if (index === settings.selected) return;
    settings.selected = index;
    update('sample');
  }
  const sampleAt = (event: PointerEvent) => {
    const index = imageSampleAt(
      view,
      stage.hasAttribute('data-vectorscope'),
      canvas,
      event,
    );
    if (index !== null) pick(index);
  };
  const unbind = bindCanvasPointer(canvas, { tap: sampleAt, drag: sampleAt });
  canvas.addEventListener('keydown', (event) => {
    const x = settings.selected % frameWidth;
    const y = Math.floor(settings.selected / frameWidth);
    const by = event.shiftKey ? patchWidth : 1;
    switch (event.key) {
      case 'Home':
        pick(grayIndex);
        break;
      case 'ArrowLeft':
        pick(settings.selected - Math.min(x, by));
        break;
      case 'ArrowRight':
        pick(settings.selected + Math.min(frameWidth - x - 1, by));
        break;
      case 'ArrowUp':
        pick(clamp(y - by, 0, frameHeight - 1) * frameWidth + x);
        break;
      case 'ArrowDown':
        pick(clamp(y + by, 0, frameHeight - 1) * frameWidth + x);
        break;
      default:
        return;
    }
    event.preventDefault();
  });

  function renderControls() {
    path.replaceChildren(
      select('摄影机输入', cameras, settings.camera, (camera) => {
        settings.camera = camera;
        update('image');
      }),
      select('调色工作空间', workspaces, settings.work, (work) => {
        settings.work = work;
        update('image');
      }),
      select(
        view === 'monitor' ? '监看 A' : '监看输出',
        monitorPresets,
        settings.monitor,
        (id) => {
          settings.monitor = id;
          update('image');
          if (view === 'monitor') renderActions();
        },
      ),
    );
    renderActions();
  }
  const exposure = slider(
    'film-ev',
    '曝光补偿',
    settings.exposure,
    -4,
    4,
    0.01,
    (v) => {
      settings.exposure = v;
      update('image');
    },
    (v) => formatReadout(v, 2, true) + ' EV',
  );
  const contrast = slider(
    'film-contrast',
    '对比度',
    settings.contrast,
    0.5,
    1.5,
    0.01,
    (v) => {
      settings.contrast = v;
      update('image');
    },
  );
  const saturation = slider(
    'film-saturation',
    '饱和度',
    settings.saturation,
    0,
    2,
    0.01,
    (v) => {
      settings.saturation = v;
      update('image');
    },
  );
  const patch = manualPatch(settings, () => {
    settings.selected = patchIndex;
    update('image');
    sync();
  });
  let extent: ExportExtent = 'frame';
  const exportExtent = select(
    'CSV 范围',
    [
      {
        id: 'frame',
        name: `整帧 · ${frame.samples.length.toLocaleString('zh-CN')} 像素`,
      },
      { id: 'scanline', name: `取样行 · ${frameWidth} 像素` },
      { id: 'point', name: '当前像素' },
    ] as const,
    extent,
    (choice) => {
      extent = choice;
    },
  );
  exportExtent.classList.add('film-export');
  readout.append(exportExtent, patch.element);

  function renderActions() {
    const reset = button(
      '复位',
      () => {
        Object.assign(settings, initialPipeline());
        exposure.set(settings.exposure);
        contrast.set(settings.contrast);
        saturation.set(settings.saturation);
        patch.reset();
        update('image');
        renderControls();
      },
      { class: 'button subtle', icon: 'reset' },
    );
    const gray = button('18% 灰', () => pick(grayIndex));
    if (view !== 'monitor') {
      actions.replaceChildren(
        step('', exposure.element, contrast.element, saturation.element),
        step(
          '',
          gray,
          button('暖色色块', () => pick(patchIndex)),
          reset,
        ),
      );
      return;
    }
    actions.replaceChildren(
      step(
        '',
        select('对照 B', monitorPresets, settings.reference, (id) => {
          settings.reference = id;
          update('image');
        }),
        button('交换 A / B', () => {
          [settings.monitor, settings.reference] = [
            settings.reference,
            settings.monitor,
          ];
          update('image');
          renderControls();
        }),
        gray,
        reset,
      ),
      frame.scope
        ? step(
            'A',
            segmented(
              '示波器',
              [
                { id: 'waveform', name: '波形' },
                { id: 'parade', name: 'RGB Parade' },
                { id: 'vectorscope', name: '矢量' },
              ],
              settings.scope,
              (scope) => {
                settings.scope = scope;
                update('scope');
              },
            ),
            segmented(
              '视频范围',
              [
                { id: 'legal', name: 'Legal' },
                { id: 'full', name: 'Full' },
              ],
              settings.range,
              (range) => {
                settings.range = range;
                update('range');
              },
            ),
          )
        : step(
            'A',
            `${rangeLabel(frame.bits, frame.range)} · 原生 ${frame.channels.join(' ')} 通道`,
          ),
    );
  }
  renderControls();
  update('initial');
  // Flush before navigation without changing the href of an unrelated link.
  function commitEdit() {
    if (pending) sync();
  }
  const listeners = new AbortController();
  for (const event of ['change', 'pointerup', 'keyup', 'click']) {
    host
      .closest('.figure-stage')!
      .addEventListener(event, commitEdit, { signal: listeners.signal });
  }
  document.addEventListener('pointerdown', commitEdit, {
    capture: true,
    signal: listeners.signal,
  });
  context.provideCsv(
    '按所选 CSV 范围导出逐像素信号、工作空间读数、显示光与取样位置',
    () => pipelineRows(frame, view, settings, replay().href, extent),
  );
  context.describePlate(() => {
    const camera = cameras.find((c) => c.id === settings.camera)!;
    const monitor = monitorInfo(settings.monitor);
    return {
      legend: [
        { text: camera.name },
        { text: workName(settings.work) },
        { text: monitor.name },
        ...(view === 'monitor'
          ? [{ text: 'B · ' + monitorInfo(settings.reference).name }]
          : []),
      ],
      notes:
        `曝光 ${settings.exposure} EV， 对比度 ${settings.contrast}，饱和度 ${settings.saturation}。输出 ${monitor.peak} cd/m²，${monitor.white} 白，${monitor.limit} 限色域。取样 x=${settings.selected % frameWidth}，y=${Math.floor(settings.selected / frameWidth)}。` +
        (settings.probe
          ? '自定 Log 色块 ' + settings.probe.join(' / ') + '。'
          : ''),
    };
  });
  return () => {
    window.clearTimeout(pending);
    listeners.abort();
    unbind();
    chart.destroy();
  };
}

/** The custom patch occupies one known location rather than replacing
 * the measured grey wedge or silently quantizing the camera input. */
function manualPatch(settings: PipelineState, applied: () => void) {
  const inputs = ['R′', 'G′', 'B′'].map((channel, i) =>
    el('input', {
      type: 'number',
      min: 0,
      max: 1,
      step: 'any',
      required: true,
      'aria-label': '摄影机 ' + channel,
      placeholder: channel,
      value: settings.probe?.[i] ?? '',
    }),
  );
  const reset = () =>
    inputs.forEach((input) => {
      input.value = '';
    });
  const form = el(
    'form',
    { class: 'film-probe' },
    el(
      'p',
      { class: 'inspector-hint' },
      '输入 0–1 摄影机 Log 码值，替换彩条中央的暖色色块。切换摄影机后，同一组数值会按新编码解释。',
    ),
    ...inputs,
    el('button', { class: 'button', type: 'submit' }, '应用码值'),
    button(
      '恢复色块',
      () => {
        settings.probe = null;
        reset();
        applied();
      },
      { class: 'button subtle' },
    ),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    settings.probe = inputs.map((input) => input.valueAsNumber) as Vec3;
    applied();
  });
  return {
    element: el(
      'details',
      { class: 'source-details' },
      el('summary', {}, '自定义摄影机码值'),
      form,
    ),
    reset,
  };
}
