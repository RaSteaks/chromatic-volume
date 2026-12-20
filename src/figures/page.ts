import { el } from '../dom';
import {
  figureHref,
  figureNav,
  figureTitle,
  findFigure,
  pushFigureHistory,
  stageOf,
  type PlotModule,
  type StageId,
} from '../shell';
import { renderHighlight } from './highlight';

export interface FigureContext {
  /** Drawing area; figures append their own canvas(es). */
  host: HTMLElement;
  /** Control row under the figure. */
  controls: HTMLElement;
  /** Live values beside the figure (numbers, swatches). */
  readout: HTMLElement;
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
  const titleGrade = el('span', { class: 'figure-title-grade' });
  const conditions = el('p', { class: 'figure-conditions' });
  const reading = el('p', { class: 'figure-reading' });
  const host = el('div', { class: 'figure-host' });
  const controls = el('div', { class: 'figure-controls' });
  const readout = el('div', { class: 'figure-readout' });
  const highlight = el('div', { class: 'figure-highlight' });
  const sourceSummary = el('summary', {});
  const provenance = el('dl', { class: 'figure-provenance' });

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
    host.replaceChildren();
    controls.replaceChildren();
    readout.replaceChildren();
    const name = figureTitle(current.id);
    title.textContent = name;
    titleGrade.replaceChildren(gradeTag(current.grade));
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
    unmount = current.mount({ host, controls, readout });
  }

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
              el('div', { class: 'figure-title-row' }, title, titleGrade),
              conditions,
              reading,
            ),
            host,
            controls,
          ),
          el(
            'aside',
            { class: 'inspector figure-inspector', 'aria-label': '看点' },
            el(
              'div',
              { class: 'inspector-content' },
              highlight,
              readout,
              el(
                'details',
                { class: 'source-details' },
                sourceSummary,
                provenance,
              ),
            ),
          ),
        ),
      ),
    ),
  );
  render();
  window.addEventListener('popstate', () => {
    cancelSelection();
    const figure = figures.get(
      new URLSearchParams(location.search).get('fig') ?? '',
    );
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
    if (!event.persisted) unmount?.();
  });
}

export function gradeTag(grade: FigureGrade) {
  return el(
    'span',
    { class: 'figure-grade', 'data-grade': grade, title: gradeTitles[grade] },
    gradeNames[grade],
  );
}
