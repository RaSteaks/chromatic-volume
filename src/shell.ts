import { displayName, displayOverride } from './display';
import { button, el, icon } from './dom';
import { presentationControls, presenting } from './presentation';
import { currentTopic, topics, type Topic } from './topics';

/**
 * Where a figure's code lives: the colour-volume workbench (`volume`) or one
 * of the figure modules. Two figures of the same module share one page; a
 * figure of the other kind is a plain link.
 */
export type FigureModule =
  | 'volume'
  | 'pipeline'
  | 'transform'
  | 'chromaticity'
  | 'spectrum'
  | 'curves'
  | 'pixels'
  | 'perception';
export type PlotModule = Exclude<FigureModule, 'volume'>;
export interface FigureEntry {
  id: string;
  title: string;
  module: FigureModule;
}
export interface StageGroup {
  name: string;
  figures: FigureEntry[];
}
export interface Stage {
  id: 'capture' | 'grade' | 'deliver';
  name: string;
  groups: StageGroup[];
}
export type StageId = Stage['id'];

const f = (module: FigureModule, id: string, title: string): FigureEntry => ({
  id,
  title,
  module,
});

/**
 * The figure catalogue, in the order of a film pipeline. This is the only
 * place figure titles are written; figure definitions are keyed by id.
 */
export const stages: Stage[] = [
  {
    id: 'capture',
    name: '拍摄',
    groups: [
      {
        name: '摄影机与信号',
        figures: [
          f('pipeline', 'pipeline', '摄影机输入与曝光'),
          f('volume', 'logc4-dwg', 'LogC4 → DWG / Intermediate'),
          f('volume', 'slog3-aces', 'S-Log3 → ACEScct'),
        ],
      },
      {
        name: '光源',
        figures: [
          f('spectrum', 'blackbody', '黑体辐射'),
          f('spectrum', 'light-mixture', '双光源加色混合'),
          f('spectrum', 'metamerism', '同色异谱'),
          f('spectrum', 'tm30', 'TM-30 色矢量图'),
        ],
      },
      {
        name: '被摄物',
        figures: [
          f('volume', 'optimal', '最优色边界'),
          f('volume', 'pointer', 'Pointer 色域'),
        ],
      },
      {
        name: '标准观察者',
        figures: [
          f('spectrum', 'cmf', 'CIE 配色函数'),
          f('spectrum', 'rgb-cmf', 'RGB 配色函数'),
        ],
      },
      {
        name: '摄影机',
        figures: [
          f('spectrum', 'luther', '相机灵敏度与 Luther 条件'),
          f('pixels', 'bayer', 'Bayer 阵列与去马赛克'),
          f('volume', 'awg4', 'ARRI Wide Gamut 4'),
          f('volume', 'sgamut3', 'S-Gamut3'),
          f('curves', 'hd', '胶片特性曲线（H&D）'),
        ],
      },
    ],
  },
  {
    id: 'grade',
    name: '调色',
    groups: [
      {
        name: '调色工作空间',
        figures: [
          f('pipeline', 'workspace', 'DWG 与 ACEScct 对照'),
          f('volume', 'dwg-aces', 'DWG / Intermediate → ACEScct'),
          f('volume', 'ap0-ap1', 'ACES2065-1 → ACEScg'),
          f('volume', 'look', '自定义 Look'),
        ],
      },
      {
        name: '工作色域',
        figures: [
          f('chromaticity', 'cie1931', 'CIE 色度图'),
          f('chromaticity', 'white-adaptation', '白点适配（D65 → D50）'),
          f('volume', 'ap1', 'ACES AP1'),
          f('volume', 'dwg', 'DaVinci Wide Gamut'),
          f('transform', 'rgc', 'ACES Reference Gamut Compression'),
        ],
      },
      {
        name: '感知空间',
        figures: [
          f('volume', 'cam16', 'CAM16-UCS 色貌空间'),
          f('volume', 'oklab', 'sRGB 在 Oklab 中'),
          f('chromaticity', 'hue-lines', '等色相线：CIELAB 与 Oklab'),
          f('volume', 'ipt', 'IPT 对照 Oklab'),
          f('volume', 'luv-lab', 'CIELUV 对照 CIELAB'),
          f('volume', 'lms', 'LMS 视锥响应（HPE 近似）'),
          f('chromaticity', 'macadam', 'MacAdam 椭圆'),
        ],
      },
      {
        name: '视觉实验',
        figures: [
          f('perception', 'chromatic-adaptation', '色适应与负后像'),
          f('perception', 'simultaneous-contrast', '同时明度对比'),
        ],
      },
      {
        name: '调色器参数',
        figures: [
          f('volume', 'hsl-bicone', 'HSL 双六棱锥'),
          f('volume', 'hsv-hexcone', 'HSV 六棱锥'),
        ],
      },
    ],
  },
  {
    id: 'deliver',
    name: '交付',
    groups: [
      {
        name: '监看与显示变换',
        figures: [
          f('pipeline', 'monitor', '输出监看与示波器'),
          f('curves', 'tonemap', '色调映射曲线'),
          f('transform', 'aces', 'ACES 2.0 输出变换'),
          f('transform', 'agx', 'Minimal AgX'),
        ],
      },
      {
        name: '编码与 HDR',
        figures: [
          f('curves', 'transfer', '传递函数'),
          f('perception', 'luminance-discrimination', 'HDR 亮度辨别'),
          f('volume', 'ictcp', 'BT.2100 PQ → ICtCp'),
          f('volume', 'jzazbz', 'Jzazbz：HDR 均匀空间'),
          f('volume', 'zcam', 'ZCAM：HDR 色貌模型'),
        ],
      },
      {
        name: '视频信号',
        figures: [
          f('volume', 'ycbcr', 'BT.709 Y′CbCr（OETF，全范围）'),
          f('pixels', 'subsampling', '色度抽样'),
          f('pixels', 'bit-depth', '位深与色带'),
        ],
      },
    ],
  },
];

export const catalogue = stages.flatMap((stage) =>
  stage.groups.flatMap((group) =>
    group.figures.map((figure) => ({ ...figure, stage: stage.id })),
  ),
);
export const findFigure = (id: string | null) =>
  catalogue.find((figure) => figure.id === id);
export const stageOf = (id: StageId) => stages.find((s) => s.id === id)!;
export const figureTitle = (id: string) => findFigure(id)?.title ?? id;
export function figureHref(id: string, topic?: Topic) {
  const params = new URLSearchParams({ fig: id });
  if (topic?.steps.some((step) => step.figure === id))
    params.set('topic', topic.id);
  // Carry the requested gamut even when this device needs to fall back to sRGB.
  // Automatic display selection and workbench-only settings stay local.
  if (displayOverride) params.set('display', displayOverride);
  const pipeline = new URLSearchParams(location.search).get('pipe');
  if (pipeline && pipeline.length <= 640) params.set('pipe', pipeline);
  if (presenting()) params.set('mode', 'present');
  return `/?${params}`;
}
export function pushFigureHistory(id: string) {
  // Restoring a paused step reapplies its figure without leaving its URL.
  const guide = currentTopic();
  if (guide && guide.topic.steps[guide.index].figure === id) return;
  const url = new URL(figureHref(id), location.origin);
  url.hash = location.hash;
  if (url.href !== location.href) history.pushState(null, '', url);
}

/** Old `?view=<tab>` links without a figure open that tab's first figure. */
const legacyViews: Record<string, string> = {
  volume: 'oklab',
  transform: 'aces',
  chromaticity: 'cie1931',
  spectrum: 'cmf',
  curves: 'transfer',
  pixels: 'subsampling',
};
/** The figure an address asks for; unknown or removed figures fall back to the first. */
export function requestedFigure(params: URLSearchParams) {
  return (
    findFigure(params.get('fig')) ??
    findFigure(legacyViews[params.get('view') ?? '']) ??
    catalogue[0]
  );
}

/** Read the rendered figure, independent of the browser's restored form values. */
function topicPicker(currentFigure: () => string | null) {
  const dialog = el('dialog', {
    class: 'topic-dialog',
    'aria-labelledby': 'topic-title',
  });
  const list = el('div', { class: 'topic-list' });
  dialog.append(
    el(
      'div',
      { class: 'topic-header' },
      el('h2', { id: 'topic-title' }, '影视专题实验'),
      button('关闭', () => dialog.close(), { class: 'button subtle' }),
    ),
    list,
  );
  function showTopics() {
    const current = currentFigure();
    list.replaceChildren();
    for (const topic of topics) {
      const steps = el('ol');
      for (const [index, step] of topic.steps.entries()) {
        const here = step.figure === current;
        const link = el(
          'a',
          {
            href: figureHref(step.figure, topic),
            ...(here ? { 'aria-current': 'step' } : {}),
          },
          el('span', { class: 'mono' }, index + 1),
          figureTitle(step.figure),
          here ? el('span', { class: 'topic-here' }, '当前图例') : null,
        );
        steps.append(el('li', {}, link));
      }
      const section = el('section', {}, el('h3', {}, topic.question), steps);
      if (topic.steps.some((step) => step.figure === current))
        list.prepend(section);
      else list.append(section);
    }
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  const trigger = button('专题', showTopics, {
    class: 'topic-trigger',
    icon: 'book',
  });
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-label', '专题实验');
  trigger.append(el('span', {}, '实验'), icon('down'));
  // Avoid restoring an open menu when returning from a step via the page cache.
  list.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('a'))
      dialog.close();
  });
  return { trigger, dialog };
}

function topicGuide(
  topic: Topic,
  index: number,
  onSelect: (id: string) => void,
  onExit: () => void,
) {
  const steps = topic.steps;
  const step = steps[index];
  const previous = steps[index - 1];
  const next = steps[index + 1];
  const task = el('p', { role: 'status' }, step.task);
  const resume = button('恢复本步', () => {
    onSelect(step.figure);
    window.scrollTo(0, 0);
  });
  const exit = button(next ? '退出专题' : '完成专题', onExit, {
    class: next ? 'button subtle' : 'button',
  });
  const element = el(
    'section',
    { class: 'topic-guide', 'aria-label': topic.question },
    el(
      'strong',
      {},
      topic.name,
      el('span', { class: 'mono' }, `${index + 1}/${steps.length}`),
    ),
    task,
    el(
      'div',
      { class: 'topic-actions' },
      previous
        ? el(
            'a',
            {
              href: figureHref(previous.figure, topic),
              title: figureTitle(previous.figure),
              class: 'button subtle',
            },
            '上一步',
          )
        : null,
      next
        ? el(
            'a',
            {
              href: figureHref(next.figure, topic),
              title: figureTitle(next.figure),
              class: 'button',
            },
            '下一步',
          )
        : null,
      resume,
      exit,
    ),
  );
  return {
    element,
    mark(id: string | null) {
      const paused = id !== step.figure;
      task.textContent = paused
        ? '当前为自定义设置。恢复本步会重新应用图例设置，退出专题可保留当前设置。'
        : step.task;
      resume.hidden = !paused;
      exit.textContent = paused || next ? '退出专题' : '完成专题';
      for (const link of element.querySelectorAll('a')) link.hidden = paused;
    },
  };
}

/** The display space describes the drawing buffer, never the monitor's calibration. */
function displayInfo() {
  const dialog = el('dialog', {
    class: 'display-dialog',
    'aria-labelledby': 'display-title',
  });
  dialog.append(
    el(
      'div',
      { class: 'topic-header' },
      el('h2', { id: 'display-title' }, '画布色彩管理'),
      button('关闭', () => dialog.close(), {
        class: 'icon-button',
        icon: 'close',
        iconOnly: true,
      }),
    ),
    el('p', { class: 'display-space' }, icon('screen'), displayName),
    el(
      'p',
      {},
      displayOverride === 'p3' && displayName === 'sRGB'
        ? '当前浏览器无法同时绘制 Display P3 画布和色样，已回退到 sRGB。'
        : '画布与界面色样使用同一显示色域。网页无法测量显示器的实际色域、白点或峰值亮度。',
    ),
    el(
      'p',
      {},
      '三维图保留原始坐标，着色时才裁剪显示范围外的通道。光谱和色度图中的单色光按显示色域近似，颜色处理方式见各图的来源与近似。',
    ),
    el(
      'p',
      {},
      'HDR 读数来自模型。请勿将屏幕上的相对亮度预览作为绝对亮度测量。',
    ),
  );
  const trigger = button(`画布 · ${displayName}`, () => dialog.showModal(), {
    class: 'display-trigger',
    icon: 'screen',
  });
  trigger.title = '画布色彩管理';
  trigger.setAttribute('aria-label', `画布色彩管理 · ${displayName}`);
  trigger.setAttribute('aria-haspopup', 'dialog');
  return { dialog, trigger };
}

/** Keep the task outside the sticky navigation to leave room on short screens. */
function stageNav(
  current: StageId,
  list: HTMLElement,
  mobile: HTMLSelectElement,
  mode: HTMLButtonElement,
  currentFigure: () => string | null,
  topic?: Topic,
) {
  const picker = topicPicker(currentFigure);
  const display = displayInfo();
  const sidebar = button(
    '收起图例列表',
    () => {
      const collapsed = list.toggleAttribute('hidden');
      sidebar.setAttribute('aria-expanded', String(!collapsed));
      sidebar.title = collapsed ? '展开图例列表' : '收起图例列表';
      sidebar.setAttribute('aria-label', sidebar.title);
    },
    { class: 'icon-button sidebar-button', icon: 'sidebar', iconOnly: true },
  );
  sidebar.setAttribute('aria-expanded', 'true');
  sidebar.setAttribute('aria-controls', list.id);
  const bar = el(
    'nav',
    { class: 'stage-nav', 'aria-label': '制作流程' },
    el(
      'div',
      { class: 'instrument-name' },
      el('img', { src: '/volume-mark.svg', width: 28, height: 28, alt: '' }),
      'Chromatic Volume',
      sidebar,
    ),
    ...stages.flatMap((stage, index) => [
      index
        ? el('span', { class: 'stage-arrow', 'aria-hidden': 'true' }, '→')
        : null,
      el(
        'a',
        {
          href: figureHref(stage.groups[0].figures[0].id, topic),
          class: 'stage-tab',
          'data-stage': stage.id,
          ...(stage.id === current ? { 'aria-current': 'page' } : {}),
        },
        icon(stage.id),
        stage.name,
      ),
    ]),
    el('label', { class: 'figure-picker' }, '图例', icon('down'), mobile),
    display.trigger,
    mode,
    picker.trigger,
  );
  const fragment = document.createDocumentFragment();
  fragment.append(bar, picker.dialog, display.dialog);
  return fragment;
}

/**
 * The figures of one stage, as links. Figures the current page can show are
 * selected in place through `onSelect` outside guided experiments.
 */
export function figureNav(
  stage: StageId,
  local: (entry: FigureEntry) => boolean,
  onSelect: (id: string) => void,
) {
  const groups = stageOf(stage).groups;
  const presentation = presentationControls();
  // Guided steps can cross stages and renderer modules. Plain links keep
  // back/forward and direct links on the same figure and instructions.
  let guide = currentTopic();
  let current: string | null = null;
  const list = el(
    'nav',
    {
      class: 'figure-list',
      id: 'figure-list',
      'aria-label': `${stageOf(stage).name}图例`,
    },
    ...groups.map((group) =>
      el(
        'div',
        { class: 'figure-group' },
        el('h3', {}, group.name),
        ...group.figures.map((entry) => {
          const link = el(
            'a',
            {
              href: figureHref(entry.id, guide?.topic),
              class: 'figure-link',
              'data-figure': entry.id,
            },
            icon(entry.module),
            el('span', {}, entry.title),
          );
          link.addEventListener('click', (event) => {
            if (guide || !local(entry) || event.metaKey || event.ctrlKey)
              return;
            event.preventDefault();
            onSelect(entry.id);
          });
          return link;
        }),
      ),
    ),
  );
  // The sticky mobile bar keeps the grouped menu available below the chart.
  const mobile = el(
    'select',
    { class: 'figure-mobile', 'aria-label': '选择图例', autocomplete: 'off' },
    el('option', { value: '', disabled: true, hidden: true }, '自定义设置'),
    ...groups.map((group) =>
      el(
        'optgroup',
        { label: group.name },
        ...group.figures.map((entry) =>
          el('option', { value: entry.id }, entry.title),
        ),
      ),
    ),
  );
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) mobile.value = current ?? '';
  });
  mobile.addEventListener('change', () => {
    const entry = findFigure(mobile.value)!;
    if (guide || !local(entry)) {
      // Back may restore this exact select from the page cache. Keep the
      // rendered figure selected until the destination takes over.
      mobile.value = current ?? '';
      location.assign(figureHref(entry.id, guide?.topic));
      return;
    }
    onSelect(entry.id);
    // An in-place selection from the readout should reveal the new figure's title.
    window.scrollTo(0, 0);
  });
  const header = stageNav(
    stage,
    list,
    mobile,
    presentation.switchMode,
    () => current,
    guide?.topic,
  );
  let instructions =
    guide && topicGuide(guide.topic, guide.index, onSelect, exitTopic);
  if (instructions) header.append(instructions.element);

  function exitTopic() {
    // Leave in place: a reload would discard custom settings and local LUTs.
    // Replace the entry so Back never restores a guide in an unguided document.
    const url = new URL(location.href);
    url.searchParams.delete('topic');
    history.replaceState(history.state, '', url);
    guide = undefined;
    instructions?.element.remove();
    instructions = undefined;
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
      '.stage-tab, .figure-link, .figure-reference',
    )) {
      const params = new URLSearchParams(link.search);
      const id = params.get('fig');
      if (id && params.has('topic')) link.setAttribute('href', figureHref(id));
    }
  }
  return {
    header,
    list,
    presentation,
    /** Mark the current figure; null when the workbench shows a custom setup. */
    mark(id: string | null) {
      current = id;
      instructions?.mark(id);
      list.querySelectorAll<HTMLAnchorElement>('.figure-link').forEach((a) => {
        if (a.dataset.figure === id) a.setAttribute('aria-current', 'true');
        else a.removeAttribute('aria-current');
      });
      mobile.value = id ?? '';
    },
  };
}

/** Turn 「figure title」 or 「stage name」 in a 看点 into a link. */
export function linkReferences(element: HTMLElement) {
  const parts = (element.textContent ?? '').split(/(「[^」]+」)/);
  if (parts.length < 2) return;
  const guide = currentTopic();
  element.replaceChildren(
    ...parts.flatMap((part) => {
      const name = /^「(.+)」$/.exec(part)?.[1];
      const id =
        catalogue.find((entry) => entry.title === name)?.id ??
        stages.find((stage) => stage.name === name)?.groups[0].figures[0].id;
      if (!name || !id) return [part];
      return [
        '「',
        el(
          'a',
          { href: figureHref(id, guide?.topic), class: 'figure-reference' },
          name,
        ),
        '」',
      ];
    }),
  );
}
