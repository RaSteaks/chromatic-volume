import { button, el } from './dom';

/** A sandbox can block both downloads and the asynchronous Clipboard API.
 * Always keep a selectable copy of this exact file, even after a new probe. */
export function csvRecovery(file: Blob) {
  const status = el('p', { role: 'status' });
  const content = el('textarea', {
    readonly: true,
    spellcheck: false,
    wrap: 'off',
    'aria-label': 'CSV 快照',
  });
  const dialog = el('dialog', {
    class: 'csv-dialog',
    'aria-label': '查看 CSV 快照',
  });
  const show = () => {
    if (!dialog.open) dialog.showModal();
    if (content.value.length === 0) content.value = snapshot;
    content.focus();
    content.select();
  };
  const notice = el('span', { class: 'csv-notice', role: 'status' });
  const copy = async () => {
    notice.textContent = '';
    try {
      await navigator.clipboard.writeText(snapshot);
      const feedback = dialog.open ? status : notice;
      feedback.textContent = '已复制 CSV。';
    } catch {
      if (!dialog.isConnected) return;
      show();
      status.textContent = '浏览器限制自动复制。已选中全部数据，可手动复制。';
    }
  };
  const open = button('查看 CSV', show, { class: 'button subtle' });
  const quickCopy = button('复制 CSV', copy, { icon: 'copy' });
  open.disabled = quickCopy.disabled = true;
  // Textareas normalize CRLF to LF. Keep the original for the clipboard.
  let snapshot = '';
  file.text().then(
    (text) => {
      snapshot = text;
      open.disabled = quickCopy.disabled = false;
    },
    () => {
      notice.textContent = '读取快照失败，请重试导出。';
    },
  );
  dialog.append(
    el(
      'div',
      { class: 'download-title' },
      el('h2', {}, 'CSV 快照'),
      button('关闭', () => dialog.close()),
    ),
    content,
    status,
    button('复制 CSV', copy, { icon: 'copy' }),
  );
  return el('div', { class: 'csv-recovery' }, open, quickCopy, notice, dialog);
}
