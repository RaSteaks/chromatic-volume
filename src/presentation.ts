import { button, el } from './dom';

export type Reading = [label: string, value: string, swatch?: string];

/** The presenter, narrow layout and figure plate use the same short list.
 * Keep the cells mounted during pointer sampling or animation. */
export function readingStrip() {
  const element = el('dl', {
    class: 'reading-strip',
    'aria-label': '图中读数',
  });
  const cells: { label: HTMLElement; value: HTMLElement; chip: HTMLElement }[] =
    [];
  let current: Reading[] = [];
  function update(...entries: Reading[]) {
    current = entries;
    while (cells.length < entries.length) {
      const label = el('dt');
      const value = el('span');
      const chip = el('i', { 'aria-hidden': 'true' });
      element.append(el('div', {}, label, el('dd', {}, chip, value)));
      cells.push({ label, value, chip });
    }
    while (cells.length > entries.length) {
      cells.pop();
      element.lastElementChild!.remove();
    }
    entries.forEach(([label, value, swatch], i) => {
      const cell = cells[i];
      if (cell.label.textContent !== label) cell.label.textContent = label;
      if (cell.value.textContent !== value) cell.value.textContent = value;
      cell.value.toggleAttribute('data-long', value.length > 13);
      cell.chip.hidden = !swatch;
      if (swatch) cell.chip.style.backgroundColor = swatch;
    });
  }
  return { element, update, values: () => current };
}

export function presenting() {
  return (
    typeof document !== 'undefined' &&
    document.documentElement.hasAttribute('data-presenting')
  );
}

/** Change the frame without remounting the figure or touching experiment
 * state. Ordinary links, including guided steps, also have to cross modules. */
export function presentationControls() {
  const root = document.documentElement;
  const fromUrl = () =>
    new URLSearchParams(location.search).get('mode') === 'present';
  const title = el('span');
  const switchMode = button('', () => change(!presenting()), {
    class: 'presentation-mode',
    icon: 'present',
  });
  switchMode.append(title);
  const options = button(
    '',
    () => expand(root.dataset.presenting !== 'adjust'),
    {
      class: 'button subtle presentation-options',
      icon: 'sliders',
    },
  );
  const optionsLabel = el('span');
  options.append(optionsLabel);
  function expand(open: boolean) {
    if (presenting()) root.dataset.presenting = open ? 'adjust' : 'focus';
    options.setAttribute('aria-expanded', String(open));
    optionsLabel.textContent = open ? '收起参数' : '参数与读数';
  }
  function apply(on: boolean) {
    root.toggleAttribute('data-presenting', on);
    expand(false);
    title.textContent = on ? '退出演示' : '演示';
    const name = on ? '退出演示' : '演示模式';
    switchMode.setAttribute('aria-label', name);
    switchMode.setAttribute('aria-pressed', String(on));
    switchMode.title = on ? '退出演示 (Esc)' : name;
    for (const link of document.querySelectorAll<HTMLAnchorElement>(
      '.stage-tab, .figure-link, .figure-reference, .topic-actions a',
    )) {
      const url = new URL(link.href);
      if (on) url.searchParams.set('mode', 'present');
      else url.searchParams.delete('mode');
      link.setAttribute('href', url.pathname + url.search + url.hash);
    }
  }
  function change(on: boolean) {
    const url = new URL(location.href);
    if (on) url.searchParams.set('mode', 'present');
    else url.searchParams.delete('mode');
    history.replaceState(history.state, '', url);
    apply(on);
    document.querySelector('.figure-stage')?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }
  window.addEventListener('popstate', () => apply(fromUrl()));
  window.addEventListener('keydown', (event) => {
    if (
      event.key !== 'Escape' ||
      !presenting() ||
      document.querySelector('dialog[open]')
    )
      return;
    change(false);
    switchMode.focus({ preventScroll: true });
  });
  apply(fromUrl());
  return {
    switchMode,
    options,
    reveal() {
      if (presenting()) expand(true);
    },
  };
}
