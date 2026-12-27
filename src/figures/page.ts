import { plateButton, platePainters, type Plate } from '../plate-source';
import { canvasSettings } from '../display';
import { readingStrip, type Reading } from '../presentation';
import { csvRecovery } from '../csv-recovery';
import { csvFile, type CsvRow } from '../csv';
import { button, el } from '../dom';
import {
  figureHref,
  figureNav,
  figureTitle,
  findFigure,
  pushFigureHistory,
  requestedFigure,
  stageOf,
  type PlotModule,
  type StageId,
} from '../shell';
import { insight, readings, renderHighlight } from './highlight';

interface PlateDetails {
  legend?: Plate['legend'];
  notes?: string;
  inset?: HTMLCanvasElement;
}
export interface FigureContext {
  /** Drawing area; figures append their own canvas(es). */
  host: HTMLElement;
  /** Control row under the figure. */
  controls: HTMLElement;
  /** Live values beside the figure (numbers, swatches). */
  readout: HTMLElement;
  /** Compact readings for presentation, small screens and figure plates. */
  measure: (...entries: Reading[]) => void;
  /** Supply the current state directly, including legends not painted on the canvas. */
  describePlate: (read: () => PlateDetails) => void;
  /** Export full-precision data from the active figure at click time. */
  provideCsv: (
    description: string,
    rows: () => CsvRow[],
    pause?: () => void,
  ) => HTMLButtonElement;
}
/**
 * How far a figure can be trusted as a reference:
 * - reference: a published standard, model or measured dataset, implemented as written;
 * - approximate: a fit or simplification of such a standard;
 * - illustrative: constructed data or a deliberately simple algorithm.
 */
export type FigureGrade = 'reference' | 'approximate' | 'illustrative';
export const gradeNames: Record<FigureGrade, string> = {
  reference: '参考',
  approximate: '近似',
  illustrative: '示意',
};
const gradeTitles: Record<FigureGrade, string> = {
  reference: '按公开标准、文献模型或实测数据实现',
  approximate: '对标准的拟合或简化，数值与完整实现有差别',
  illustrative: '构造数据或简化算法，只说明机制',
};
export interface Provenance {
  /** Evidence is visible on the closed disclosure, separate from model grade. */
  method:
    | '独立数值对照'
    | '数值抽查'
    | '性质验证'
    | '模型对照'
    | '实验数据重绘'
    | '教学近似'
    | '视觉示意';
  /** Evidence for this particular reading, or the limits of a demonstration. */
  verification: string;
  /** Datasets and their origin. */
  data?: string;
  /** Observer, illuminant, adaptation, encoding domain. */
  domain?: string;
  /** What is fitted, simplified or left out. */
  approximation?: string;
  /** Standards and papers. */
  reference?: string;
  links?: { label: string; href: string }[];
}
const provenanceLabels = [
  ['verification', '验证范围'],
  ['data', '数据源'],
  ['domain', '计算域'],
  ['approximation', '近似'],
  ['reference', '文献'],
] as const;
export interface FigureDef {
  /** Key into the stage catalogue in `src/shell.ts`, which holds the title. */
  id: string;
  /** One specification line: observer, illuminant, domain, sampling. */
  conditions: string;
  /** How to read the drawing: what the marks, positions and colours stand for. */
  reading: string;
  grade: FigureGrade;
  /** Lead with the finding and any links. Later sentences expand on demand. */
  highlight: string;
  provenance: Provenance;
  mount(context: FigureContext): () => void;
}
export type FigureGroup = { figures: FigureDef[] };

const loaders: Record<PlotModule, () => Promise<{ groups: FigureGroup[] }>> = {
  pipeline: () => import('./pipeline'),
  transform: () => import('./transform'),
  chromaticity: () => import('./chromaticity'),
  spectrum: () => import('./spectrum'),
  curves: () => import('./curves'),
  pixels: () => import('./pixels'),
  perception: () => import('./perception'),
};

/** Keep definitions from visited modules for synchronous back/forward navigation. */
export async function loadFigures(
  module: PlotModule,
  figures = new Map<string, FigureDef>(),
) {
  const { groups } = await loaders[module]();
  for (const group of groups)
    for (const figure of group.figures) figures.set(figure.id, figure);
  return figures;
}
export function mountFigures(
  stage: StageId,
  initial: string,
  figures: Map<string, FigureDef>,
) {
  const root = document.querySelector<HTMLDivElement>('#app')!;
  let current = figures.get(initial)!;
  let unmount: (() => void) | null = null;

  const nav = figureNav(stage, (entry) => entry.module !== 'volume', select);
  const title = el('h1', {});
  const titleGrade = button(
    '',
    () => {
      nav.presentation.reveal();
      evidence.open = true;
      sourceSummary.focus({ preventScroll: true });
      sourceSummary.scrollIntoView({ block: 'start' });
    },
    { class: 'figure-grade', icon: 'book' },
  );
  titleGrade.setAttribute('aria-controls', 'figure-evidence');
  const gradeText = el('span');
  titleGrade.append(gradeText);
  const actions = el('div', { class: 'figure-actions' });
  const strip = readingStrip();
  const conditions = el('p', { class: 'figure-conditions' });
  const reading = el('p', { class: 'figure-reading' });
  const host = el('div', { class: 'figure-host' });
  const controls = el('div', { class: 'figure-controls' });
  const readout = el('div', { class: 'figure-readout' });
  const inspector = el('aside', {
    class: 'inspector figure-inspector',
    'aria-label': '读数与看点',
  });
  const highlight = el('div', { class: 'figure-highlight' });
  const sourceSummary = el('summary', {});
  const provenance = el('dl', { class: 'figure-provenance' });
  const evidence = el(
    'details',
    { class: 'source-details', id: 'figure-evidence' },
    sourceSummary,
    provenance,
  );
  const exportNotice = el('div', { class: 'chart-download', hidden: true });
  let dataUrl = '';
  function releaseFile() {
    exportNotice.hidden = true;
    exportNotice.replaceChildren();
    if (dataUrl) URL.revokeObjectURL(dataUrl);
    dataUrl = '';
  }
  let pauseChart: (() => void) | undefined;
  let plateDetails: (() => PlateDetails) | undefined;
  const plate = plateButton(
    () => pauseChart?.(),
    (surface) => {
      const plot = host.querySelector('canvas')!;
      const { inset, legend, notes } = plateDetails?.() ?? {};
      function renderChart(
        source: HTMLCanvasElement,
        width: number,
        height: number,
      ) {
        const paint = platePainters.get(source);
        if (!paint || current.id === 'bit-depth') {
          // A resize while the dialog is open must not resample the
          // original grey-code experiment when the paper colour changes.
          const frozen = el('canvas', {
            width: source.width,
            height: source.height,
          });
          frozen.getContext('2d', canvasSettings)!.drawImage(source, 0, 0);
          return frozen;
        }
        const image = surface(width, height);
        const ctx = image.getContext('2d', canvasSettings)!;
        ctx.fillStyle = '#161616';
        ctx.fillRect(0, 0, width, height);
        paint(ctx, width, height);
        return image;
      }
      const graphic = renderChart(plot, inset ? 760 : 1120, 540);
      const method = current.provenance;
      return {
        id: current.id,
        title: figureTitle(current.id),
        conditions: gradeNames[current.grade] + ' · ' + current.conditions,
        readings: strip.values(),
        caption: current.reading,
        credit: [method.data, method.reference].filter(Boolean).join(' · '),
        notes: [notes, method.approximation].filter(Boolean).join('　'),
        graphic,
        legend,
        inset: inset ? renderChart(inset, 340, 290) : undefined,
      };
    },
  );
  const provideCsv: FigureContext['provideCsv'] = (
    description,
    rows,
    pause,
  ) => {
    pauseChart = pause;
    const download = button(
      '导出 CSV',
      () => {
        // The readout must remain at the exact sample marked in the file.
        pause?.();
        releaseFile();
        const snapshot = rows();
        const file = csvFile(snapshot);
        dataUrl = URL.createObjectURL(file);
        // A click on a blob link cannot tell us whether an iframe allowed
        // the transfer. Offer the frozen bytes without claiming delivery.
        const retry = el(
          'a',
          {
            class: 'button',
            href: dataUrl,
            download: `chromatic-volume-${current.id}.csv`,
          },
          '重新下载 CSV',
        );
        exportNotice.hidden = false;
        exportNotice.replaceChildren(
          el(
            'span',
            { role: 'status' },
            `已生成 ${snapshot.length} 行 CSV。若下载未开始，可重试或复制快照。`,
          ),
          retry,
          csvRecovery(file),
          button(
            '关闭导出提示',
            () => {
              releaseFile();
              download.focus();
            },
            { class: 'icon-button', icon: 'close', iconOnly: true },
          ),
        );
        retry.click();
      },
      { class: 'button subtle', icon: 'download' },
    );
    download.title = description;
    download.setAttribute('aria-description', description);
    actions.append(download);
    return download;
  };

  let pending: number | undefined;
  function cancelSelection() {
    if (pending === undefined) return;
    window.clearTimeout(pending);
    pending = undefined;
    host.removeAttribute('aria-busy');
  }
  async function select(id: string) {
    cancelSelection();
    const entry = findFigure(id)!;
    if (!figures.has(id) && entry.module !== 'volume') {
      // Keep the current figure usable while loading. A failed or stalled
      // import retries through the normal page with its recovery actions.
      const openPage = () => {
        cancelSelection();
        location.assign(figureHref(id) + location.hash);
      };
      host.setAttribute('aria-busy', 'true');
      const timer = window.setTimeout(openPage, 12000);
      pending = timer;
      try {
        await loadFigures(entry.module, figures);
      } catch {
        if (pending === timer) openPage();
        return;
      }
      // A late import may populate the cache, but a newer selection wins.
      if (pending !== timer) return;
      cancelSelection();
    }
    current = figures.get(id)!;
    pushFigureHistory(id);
    render();
  }
  function render() {
    unmount?.();
    releaseFile();
    pauseChart = undefined;
    plateDetails = undefined;
    actions.replaceChildren(nav.presentation.options, plate);
    strip.update();
    // An inspector or settings view can be several screens long. An in-place
    // navigation should land at the new figure and its first reading.
    inspector.scrollTop = 0;
    host.parentElement!.scrollTop = 0;
    host.replaceChildren();
    controls.replaceChildren();
    readout.replaceChildren();
    const name = figureTitle(current.id);
    title.textContent = name;
    titleGrade.dataset.grade = current.grade;
    gradeText.textContent = gradeNames[current.grade];
    titleGrade.title = gradeTitles[current.grade];
    titleGrade.setAttribute(
      'aria-label',
      `${gradeText.textContent} · 查看来源与近似`,
    );
    conditions.textContent = current.conditions;
    reading.textContent = current.reading;
    renderHighlight(highlight, current.highlight);
    sourceSummary.textContent = `来源与近似 · ${current.provenance.method}`;
    provenance.replaceChildren(
      ...provenanceLabels.flatMap(([key, label]) =>
        current.provenance[key]
          ? [el('dt', {}, label), el('dd', {}, current.provenance[key]!)]
          : [],
      ),
    );
    if (current.provenance.links) {
      provenance.append(
        el('dt', {}, '查阅原文'),
        el(
          'dd',
          { class: 'figure-source-links' },
          ...current.provenance.links.map((link) =>
            el(
              'a',
              {
                href: link.href,
                target: '_blank',
                rel: 'noopener noreferrer',
              },
              link.label,
            ),
          ),
        ),
      );
    }
    nav.mark(current.id);
    host.dataset.figure = current.id;
    document.title = `${name} · ${stageOf(stage).name} · Chromatic Volume`;
    unmount = current.mount({
      host,
      controls,
      readout,
      provideCsv,
      measure: strip.update,
      describePlate: (read) => {
        plateDetails = read;
      },
    });
  }

  inspector.append(
    el(
      'div',
      { class: 'inspector-content' },
      readings('实时读数', readout),
      insight(highlight),
      evidence,
    ),
  );
  root.replaceChildren(
    el(
      'main',
      { class: 'workbench-page figure-page' },
      el(
        'section',
        { class: 'lab figure-lab', 'aria-label': stageOf(stage).name },
        nav.header,
        el(
          'div',
          { class: 'figure-workspace' },
          el(
            'aside',
            { class: 'target-sidebar', 'aria-label': '图例列表' },
            nav.list,
          ),
          el(
            'section',
            { class: 'figure-stage' },
            el(
              'div',
              { class: 'figure-heading' },
              el(
                'div',
                { class: 'figure-title-row' },
                title,
                titleGrade,
                actions,
              ),
              conditions,
              reading,
              exportNotice,
            ),
            strip.element,
            host,
            controls,
          ),
          inspector,
        ),
      ),
    ),
  );
  render();
  window.addEventListener('popstate', () => {
    cancelSelection();
    const entry = requestedFigure(new URLSearchParams(location.search));
    const figure = entry.stage === stage ? figures.get(entry.id) : undefined;
    // A figure of another page (or of the workbench) needs a full load.
    if (!figure) location.reload();
    else if (figure !== current) {
      current = figure;
      render();
    }
  });
  window.addEventListener('pagehide', (event) => {
    cancelSelection();
    // A history-cache restore resumes this same figure, including its observers and controls.
    if (!event.persisted) {
      releaseFile();
      unmount?.();
    }
  });
}
