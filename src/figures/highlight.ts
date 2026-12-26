import { el, icon } from '../dom';
import { linkReferences } from '../shell';

/** Plots and the two-volume workbench share the same reading order. */
export function readings(title: string, ...content: HTMLElement[]) {
  return el(
    'section',
    { class: 'instrument-readings' },
    el('h2', { class: 'inspector-title' }, icon('probe'), title),
    ...content,
  );
}

export function insight(highlight: HTMLElement) {
  return el(
    'section',
    { class: 'instrument-insight' },
    el('h2', { class: 'inspector-title' }, icon('insight'), '读图要点'),
    highlight,
  );
}

/** Keep the conclusion and any linked experiment visible before the explanation. */
export function renderHighlight(element: HTMLElement, text: string) {
  // Sampling and camera changes must not close a disclosure the reader opened.
  if (element.textContent === text) return;
  const end = text.indexOf('。', text.lastIndexOf('」') + 1) + 1;
  if (!end || end === text.length) {
    element.textContent = text;
    linkReferences(element);
    return;
  }
  const summary = el('summary', {}, text.slice(0, end));
  linkReferences(summary);
  element.replaceChildren(
    el(
      'details',
      { class: 'figure-principle' },
      summary,
      el('p', {}, text.slice(end)),
    ),
  );
}
