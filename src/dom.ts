type Child = Node | string | number | null | false;
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | boolean> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== false)
      element.setAttribute(key, value === true ? '' : String(value));
  }
  element.append(
    ...children
      .filter(
        (child): child is Node | string | number =>
          child !== null && child !== false,
      )
      .map((child) => (typeof child === 'number' ? String(child) : child)),
  );
  return element;
}
const paths = {
  reset: 'M3 10a9 9 0 1 1 2 8M3 4v6h6',
  code: 'm8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16',
  up: 'm6 14 6-6 6 6',
  down: 'm6 10 6 6 6-6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  play: 'm8 4 12 8-12 8V4Z',
  pause: 'M8 4v16M16 4v16',
  sliders: 'M4 5h16M4 12h16M4 19h16M8 2v6m8 1v6m-6 1v6',
  capture:
    'M3 6h12a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm13 4 6-3v10l-6-3M5 9h4',
  grade:
    'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20ZM12 2v5m8.66 10-4.33-2.5M3.34 17l4.33-2.5M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10Z',
  deliver: 'M4 11v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8M12 15V3M7 8l5-5 5 5',
  screen: 'M3 4h18a1 1 0 0 1 1 1v12H2V5a1 1 0 0 1 1-1Zm9 13v4m-5 0h10',
  book: 'M12 6C9 4 6 4 2 4v14c4 0 7 0 10 2 3-2 6-2 10-2V4c-4 0-7 0-10 2Zm0 0v14',
  probe:
    'M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16ZM12 1v6m0 10v6M1 12h6m10 0h6m-10-10v4m-2-2h4',
  pipeline:
    'M3 5h5v5H3zM16 14h5v5h-5zM8 7.5h8.5a2 2 0 0 1 2 2V14M5.5 10v4.5a2 2 0 0 0 2 2H16',
  volume: 'm12 2 9 5v10l-9 5-9-5V7l9-5Zm0 20V12L3 7m9 5 9-5',
  spectrum: 'M2 19h20M2 15h2c3.5 0 3.5-11 6.5-11 3.5 0 3.5 11 9 11H22',
  curves: 'M3 3v18h18M6 16C17 16 9 6 20 6',
  pixels: 'M3 3h7v7H3Zm11 0h7v7h-7ZM3 14h7v7H3Zm11 0h7v7h-7Z',
  perception:
    'M2 12q10-15 20 0-10 15-20 0ZM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 1 0 0-7Z',
  transform: 'M3 7h16m-4-4 4 4-4 4m6 6H5m4-4-4 4 4 4',
  chromaticity: 'M6 21C-1 7 9-4 21 11L6 21Zm1-4L9 7l8 4-10 6Z',
  present: 'M2 4h20M4 4v12h16V4M12 16v5M8 21h8M9 7l5 3-5 3z',
  plate: 'M4 3h16v18H4zM8 7h8M8 17h8M8 14l3-4 2 2 3-3',
  copy: 'M8 8h12v13H8zM16 4V3H4v13h1',
  sidebar: 'M3 4h18v16H3Zm6 0v16',
  insight: 'M5 9a7 7 0 1 1 14 0c0 4-4 5-4 8H9c0-3-4-4-4-8ZM9 21h6',
  close: 'M5 5l14 14M5 19 19 5',
};
export type IconName = keyof typeof paths;
export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.5',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  }))
    svg.setAttribute(key, value);
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
export function button(
  label: string,
  onClick: () => void,
  options: { icon?: IconName; class?: string; iconOnly?: boolean } = {},
): HTMLButtonElement {
  const item = el(
    'button',
    {
      type: 'button',
      class: options.class ?? 'button',
      ...(options.iconOnly ? { 'aria-label': label, title: label } : {}),
    },
    options.icon ? icon(options.icon) : null,
    options.iconOnly ? null : label,
  );
  item.addEventListener('click', onClick);
  return item;
}
/** Keep the instructions beside the chart appropriate to the primary input device. */
export function stepNote(text: string, touchText?: string) {
  return el(
    'span',
    { class: 'step-note' },
    ...(touchText
      ? [
          el('span', { class: 'pointer-hint' }, text),
          el('span', { class: 'touch-hint' }, touchText),
        ]
      : [text]),
  );
}
export function slider(
  id: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step: number | 'any',
  onInput: (value: number) => void,
  format = (n: number) => n.toFixed(2),
) {
  const output = el('output', { for: id, class: 'value' }, format(value));
  const input = el('input', {
    id,
    type: 'range',
    'aria-label': label,
    min,
    max,
    step,
    value,
  });
  const paint = () =>
    input.style.setProperty(
      '--range',
      `${((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100}%`,
    );
  paint();
  input.addEventListener('input', () => {
    output.value = format(Number(input.value));
    paint();
    onInput(Number(input.value));
  });
  return {
    element: el(
      'div',
      { class: 'field' },
      el(
        'div',
        { class: 'field-label' },
        el('label', { for: id }, label),
        output,
      ),
      input,
    ),
    input,
    set: (n: number) => {
      input.value = String(n);
      // Range inputs clamp and snap assigned values to their own step grid.
      const sampled = input.valueAsNumber;
      output.value = format(sampled);
      paint();
      return sampled;
    },
  };
}
export function toggle(
  id: string,
  label: string,
  checked: boolean,
  onChange: (value: boolean) => void,
) {
  const input = el('input', { id, type: 'checkbox', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return el(
    'label',
    { class: 'toggle', for: id },
    input,
    el('span', { class: 'toggle-track', 'aria-hidden': 'true' }),
    el('span', {}, label),
  );
}
