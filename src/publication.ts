import { displayName } from './display';
import { button, el } from './dom';
import { graphic, svgElement } from './plate-graphics';
import { platePdf } from './plate-pdf';
import type { Plate } from './plate-source';
export { plateSurface } from './plate-graphics';

const font = '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
const margin = 40;
const width = 1200;
const span = width - 2 * margin;
const ink = '#161616';

/** The paper can change, but the samples always retain the instrument's
 * neutral surround. All labels are text nodes, including user LUT names. */
function compose(plate: Plate, light: boolean, scale: number, caption: string) {
  const page = svgElement('svg', {
    'font-family': font,
    'xml:lang': 'zh-CN',
    role: 'img',
  });
  const paper = light ? '#ffffff' : '#101010';
  const primary = light ? '#141414' : '#fafafa';
  const secondary = light ? '#404040' : '#c4c4c4';
  const border = light ? '#aaaaaa' : '#575757';
  const background = svgElement('rect', {
    width: '100%',
    height: '100%',
    fill: paper,
  });
  page.append(
    svgElement('title', {}, plate.title),
    svgElement('desc', {}, caption),
    background,
  );
  const ruler = el('canvas').getContext('2d')!;
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    color: string,
    weight = 400,
  ) {
    const node = svgElement(
      'text',
      { x, y, fill: color, 'font-size': size, 'font-weight': weight },
      value,
    );
    page.append(node);
    return node;
  }
  function line(y: number) {
    page.append(
      svgElement('path', { d: `M${margin} ${y}h${span}`, stroke: border }),
    );
  }
  let y = 45;
  function paragraph(value: string, size: number, color: string) {
    if (!value) return;
    ruler.font = size + 'px ' + font;
    let row = '';
    // Keep punctuation with the preceding word and break long unspaced
    // identifiers as needed. Every line is measured using the plate font.
    const parts =
      value
        .replace(/\s+/g, ' ')
        .match(/(?:[a-zA-Z0-9.%°_+\-/]{1,44}|.)[。！？；，、）]*/gu) ?? [];
    for (const part of parts) {
      if (row && ruler.measureText(row + part).width > span - 10) {
        text(row, margin, y, size, color);
        y += size * 1.55;
        row = '';
      }
      row += row ? part : part.trimStart();
    }
    text(row, margin, y, size, color);
    y += size * 1.55;
  }
  text(plate.title, margin, y, 32, primary, 600);
  text(
    'Chromatic Volume',
    width - margin,
    y - 4,
    18,
    secondary,
    600,
  ).setAttribute('text-anchor', 'end');
  y += 33;
  paragraph(plate.conditions, 17, secondary);
  line(y - 6);
  y += 19;
  const cellWidth = span / plate.readings.length;
  for (const [i, [label, value, chip]] of plate.readings.entries()) {
    const x = margin + i * cellWidth;
    for (const [title, baseline, baseSize, weight] of [
      [label, y, 16, 400],
      [value, y + 32, 24, 600],
    ] as const) {
      const key = weight === 600 && !!chip;
      if (key)
        page.append(
          svgElement('rect', {
            x,
            y: baseline - 18,
            width: 19,
            height: 19,
            fill: chip!,
            stroke: border,
          }),
        );
      const offset = key ? 28 : 0;
      ruler.font = weight + ' ' + baseSize + 'px ' + font;
      const size =
        Math.min(
          1,
          (cellWidth - offset - 12) /
            Math.max(1, ruler.measureText(title).width),
        ) * baseSize;
      text(
        title,
        x + offset,
        baseline,
        size,
        weight === 600 ? primary : secondary,
        weight,
      );
    }
  }
  y += 52;
  const top = y;
  const field = svgElement('rect', { x: margin, y, width: span, fill: ink });
  page.append(field);
  if (plate.legend?.length) {
    y += 25;
    let x = margin + 18;
    ruler.font = '15px ' + font;
    for (const item of plate.legend) {
      const w = ruler.measureText(item.text).width + 24;
      if (x + w > width - margin) {
        x = margin + 18;
        y += 24;
      }
      text(item.text, x, y, 15, item.color || '#eeeeee');
      x += w;
    }
    y += 8;
  }
  const place = (
    canvas: HTMLCanvasElement,
    x: number,
    top: number,
    w: number,
    h: number,
  ) => {
    const svg = graphic(canvas);
    svg.setAttribute('x', String(x));
    svg.setAttribute('y', String(top));
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    page.append(svg);
  };
  const chartWidth = plate.inset ? 760 : span;
  const height = Math.min(
    630,
    Math.max(
      425,
      Math.round((chartWidth * plate.graphic.height) / plate.graphic.width),
    ),
  );
  place(plate.graphic, margin, y, chartWidth, height);
  if (plate.inset) {
    const x = margin + chartWidth + 10;
    text('CIE 1960 uv   /   白点局部', x + 15, y + 105, 16, '#eeeeee');
    place(plate.inset, x, y + 120, 340, 290);
  }
  y += height;
  field.setAttribute('height', String(y - top));
  y += 32;
  paragraph(caption, 18, primary);
  paragraph(plate.notes, 15, secondary);
  y += 5;
  line(y);
  y += 24;
  paragraph('来源　' + plate.credit, 15, secondary);
  paragraph(
    '源画布　' +
      displayName +
      '　·　图内色样受显示色域限制，读数按标明的计算条件给出。',
    15,
    secondary,
  );
  y = Math.ceil(y + 12);
  page.setAttribute('viewBox', `0 0 ${width} ${y}`);
  page.setAttribute('width', String(width * scale));
  page.setAttribute('height', String(y * scale));
  return new Blob([new XMLSerializer().serializeToString(page)], {
    type: 'image/svg+xml;charset=utf-8',
  });
}

const pngFile = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) =>
      blob ? resolve(blob) : reject(new Error('PNG 编码失败')),
    );
  });

export function showPlate(
  dialog: HTMLDialogElement,
  status: HTMLElement,
  plate: Plate,
) {
  let preview = el('img');
  const paper = el(
    'select',
    { 'aria-label': '纸面' },
    el('option', { value: 'light' }, '白纸'),
    el('option', { value: 'dark' }, '深色'),
  );
  const size = el(
    'select',
    { 'aria-label': '图版宽度' },
    el('option', { value: 2 }, '2400 px'),
    el('option', { value: 3 }, '3600 px'),
  );
  const caption = el(
    'textarea',
    { rows: 2, maxlength: 280, 'aria-label': '图注' },
    plate.caption,
  );
  const retry = el('a', { class: 'button', hidden: true });
  let source = '',
    fileUrl = '';
  function release() {
    if (fileUrl) URL.revokeObjectURL(fileUrl);
    fileUrl = '';
    retry.hidden = true;
    retry.removeAttribute('href');
  }
  function refresh() {
    release();
    if (source) URL.revokeObjectURL(source);
    source = URL.createObjectURL(
      compose(
        plate,
        paper.value === 'light',
        Number(size.value),
        caption.value,
      ),
    );
    // Reusing an image while a large SVG is decoding can expose the
    // previous frame's naturalWidth and pixels after a resolution change.
    const next = el('img', {
      alt: plate.title + ' · 出版图版预览',
      src: source,
    });
    preview.replaceWith(next);
    preview = next;
    status.textContent = '图版已按当前取样固定。';
  }
  const formats = ['SVG', 'PNG', 'PDF'] as const;
  const actions = formats.map((name) =>
    button(
      '下载 ' + name,
      async () => {
        const current = source;
        release();
        status.textContent = '正在生成 ' + name + '…';
        actions.forEach((item) => (item.disabled = true));
        try {
          let url = current;
          if (name !== 'SVG') {
            const frame = preview;
            await frame.decode();
            if (!dialog.open || source !== current) return;
            const canvas = el('canvas', {
              width: frame.naturalWidth,
              height: frame.naturalHeight,
            });
            // Use a common sRGB raster for both fixed-layout formats. The SVG
            // retains the original colour syntax, including Display P3.
            const ctx = canvas.getContext('2d', { colorSpace: 'srgb' })!;
            ctx.drawImage(frame, 0, 0);
            const file =
              name === 'PNG' ? await pngFile(canvas) : await platePdf(canvas);
            if (!dialog.open || source !== current) return;
            url = fileUrl = URL.createObjectURL(file);
          }
          retry.href = url;
          retry.download =
            'chromatic-volume-' + plate.id + '.' + name.toLowerCase();
          retry.textContent = '重新下载 ' + name;
          retry.hidden = false;
          status.textContent = name + ' 已生成。若下载未开始，可以重试。';
          retry.click();
        } catch (error) {
          if (dialog.open && source === current) {
            status.textContent = '生成失败，请选择较小尺寸或下载 SVG。';
            console.error('Figure plate export failed', error);
          }
        } finally {
          actions.forEach((item) => (item.disabled = false));
        }
      },
      { class: 'button', icon: 'download' },
    ),
  );
  const choices = el(
    'div',
    { class: 'plate-options' },
    el('label', {}, '纸面', paper),
    el('label', {}, '图版宽度', size),
    ...actions,
  );
  const edit = el('label', { class: 'plate-caption' }, '图注', caption);
  const note = el(
    'p',
    { class: 'plate-note' },
    '纸色只改变图表外围。SVG 保留曲线与文字，位深色带、色度底色和球面点色含栅格图层。PNG 与单页 PDF 使用 sRGB 栅格。',
  );
  dialog.append(
    choices,
    preview,
    edit,
    note,
    el('div', { class: 'plate-result' }, status, retry),
  );
  paper.addEventListener('change', refresh);
  size.addEventListener('change', refresh);
  caption.addEventListener('change', refresh);
  dialog.addEventListener(
    'close',
    () => {
      URL.revokeObjectURL(source);
      release();
    },
    { once: true },
  );
  refresh();
}
