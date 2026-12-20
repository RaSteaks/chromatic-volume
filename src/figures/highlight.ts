import { el } from '../dom';
import { linkReferences } from '../shell';

/** Keep the conclusion and any linked experiment visible above the live values. */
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
