import { button, el } from './dom';
import type { Reading } from './presentation';

export type PlateSurface = (width: number, height: number) => HTMLCanvasElement;
export interface Plate {
  id: string;
  title: string;
  conditions: string;
  caption: string;
  credit: string;
  notes: string;
  readings: Reading[];
  graphic: HTMLCanvasElement;
  legend?: { text: string; color?: string }[];
  inset?: HTMLCanvasElement;
}

/** Reuse the live drawing functions. Pixel experiments may keep the actual
 * sample grid instead, so a larger output cannot invent extra grey levels. */
export const platePainters = new WeakMap<
  HTMLCanvasElement,
  (ctx: CanvasRenderingContext2D, width: number, height: number) => void
>();

export function plateButton(
  freeze: () => void,
  capture: (surface: PlateSurface) => Plate | undefined,
) {
  const trigger = button(
    '图版',
    async () => {
      freeze();
      const dialog = el('dialog', {
        class: 'plate-dialog',
        'aria-label': '出版图版',
      });
      const close = button('关闭', () => dialog.close(), {
        icon: 'close',
        iconOnly: true,
        class: 'icon-button',
      });
      const status = el('p', { role: 'status' }, '正在准备当前图版…');
      dialog.append(
        el('div', { class: 'download-title' }, el('h2', {}, '出版图版'), close),
        status,
      );
      document.body.append(dialog);
      dialog.addEventListener('close', () => dialog.remove(), { once: true });
      dialog.showModal();
      try {
        const { plateSurface, showPlate } = await import('./publication');
        if (!dialog.open) return;
        const snapshot = capture(plateSurface);
        if (!snapshot) {
          dialog.close();
          return;
        }
        showPlate(dialog, status, snapshot);
      } catch (error) {
        status.textContent = '图版生成失败。请关闭后重试。';
        console.error('Figure plate generation failed', error);
      }
    },
    { class: 'button subtle plate-trigger', icon: 'plate' },
  );
  trigger.title = '出版图版 · SVG、PNG、PDF';
  trigger.setAttribute('aria-label', '出版图版');
  trigger.setAttribute('aria-haspopup', 'dialog');
  return trigger;
}
