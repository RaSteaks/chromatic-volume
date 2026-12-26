import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { catalogue } from '../../src/shell';

test('presentation keeps the active measurement, reflows without remounting, and follows the figure menu', async ({
  page,
}) => {
  await page.goto('/?fig=cie1931&display=srgb');
  const plot = page.locator('.figure-host canvas');
  const sameCanvas = await plot.elementHandle();
  const strip = page.locator('.reading-strip');
  await page.locator('#gamut-cycle').fill('2');
  await page.getByRole('button', { name: 'xy', exact: true }).click();
  const initialWidth = (await plot.boundingBox())!.width;
  await page.getByRole('button', { name: '演示模式' }).click();
  await expect(strip).toBeInViewport();
  await expect(strip).toContainText('99.44%');
  await expect(strip).toContainText('87.76%');
  await expect(plot).toHaveAttribute('data-plane', 'xy');
  expect((await plot.boundingBox())!.width).toBeGreaterThan(initialWidth);
  await expect(page.locator('.target-sidebar')).toBeHidden();
  await page.getByRole('button', { name: '参数与读数' }).click();
  await page.getByLabel('读数位置').selectOption('d65');
  await page.getByRole('button', { name: '收起参数' }).click();
  await expect(strip).toContainText('0.3127');
  await expect(strip).toContainText('+0.0032');
  await page.getByRole('button', { name: '画布色彩管理 · sRGB' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: '退出演示' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.target-sidebar')).toBeVisible();
  expect(await sameCanvas!.evaluate((c) => c.isConnected)).toBe(true);
  await expect(page.getByLabel('读数位置')).toHaveValue('d65');
  await expect(page.locator('#gamut-cycle')).toHaveValue('2');
  await page.getByRole('button', { name: '演示模式' }).click();
  await page.getByLabel('选择图例').selectOption('oklab');
  await expect(page).toHaveURL(/fig=oklab.*mode=present/);
  await expect(strip).toContainText('#649');
  await page.getByRole('button', { name: '参数与读数' }).click();
  await page.getByRole('button', { name: '对照黄与蓝' }).click();
  await page.getByRole('button', { name: '收起参数' }).click();
  await expect(strip).toContainText('#721');
  await expect(strip).toContainText('#9');
  await expect(strip).toContainText('101.723');
  await page.getByRole('button', { name: '退出演示' }).click();
  await expect(page.locator('#sample-index')).toHaveValue('9');
});

for (const stage of ['capture', 'grade', 'deliver']) {
  test(
    stage +
      ' figures show a compact live measurement in presentation and on phones',
    async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      for (const entry of catalogue.filter((c) => c.stage === stage)) {
        await page.setViewportSize({ width: 1280, height: 720 });
        await page.goto('/?fig=' + entry.id + '&mode=present');
        const strip = page.locator('.reading-strip');
        await expect(strip.locator('dd').first(), entry.id).toBeInViewport();
        await expect(strip, entry.id).not.toContainText(
          /undefined|NaN|Infinity/,
        );
        await expect(
          page.locator('.figure-stage canvas').first(),
          entry.id,
        ).toBeInViewport();
        await page.setViewportSize({ width: 390, height: 844 });
        await page.getByRole('button', { name: '退出演示' }).click();
        await expect(strip.locator('dd').last(), entry.id).toBeInViewport();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          entry.id,
        ).toBeLessThanOrEqual(390);
      }
      expect(errors).toEqual([]);
    },
  );
}

test('the right Oklab marker stays blue and picks B even behind a foreground sample', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?fig=oklab&display=srgb');
  await page.getByRole('button', { name: '对照黄与蓝' }).click();
  const chart = page.locator('.volume-panel canvas').last();
  await expect(page.locator('#sample-index')).toHaveValue('9');
  // The 9³ sRGB grid contains just one pure blue. At this camera the
  // foreground is #673. The marker and its separate key should both be blue.
  const centers = async () =>
    chart.evaluate((canvas: HTMLCanvasElement) => {
      const { width, height } = canvas;
      const data = canvas
        .getContext('2d')!
        .getImageData(0, 0, width, height).data;
      const hits = [];
      for (let y = 3; y < height - 3; y++)
        for (let x = 3; x < width - 3; x++) {
          const blue = (i: number) =>
            data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 255;
          const i = (y * width + x) * 4;
          if (
            blue(i) &&
            blue(i - 8) &&
            blue(i + 8) &&
            blue(i - 8 * width) &&
            blue(i + 8 * width)
          )
            hits.push({ x, y });
        }
      return hits;
    });
  for (const mode of ['等轴', '正视', '俯视']) {
    await page.getByRole('button', { name: mode, exact: true }).click();
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    const points = await centers();
    expect(points.length, mode).toBeGreaterThan(2);
    for (const hit of [points[0], points.at(-1)!]) {
      await chart.click({ position: hit });
      await expect(page.locator('#sample-index'), mode).toHaveValue('9');
    }
  }
});

test('embedded CSV recovery retains the frozen bytes if downloading is blocked', async ({
  page,
}) => {
  await page.goto('/?fig=cmf');
  const url = new URL('/?fig=blackbody&display=srgb', page.url());
  url.hostname = 'localhost';
  await page.setContent(
    `<!doctype html><iframe title="受限图表" width="390" height="740" sandbox="allow-scripts allow-same-origin" src="${url}"></iframe>`,
  );
  const f = page.frameLocator('iframe');
  await f.getByRole('button', { name: '6504 K', exact: true }).click();
  await f.getByRole('button', { name: '导出 CSV' }).click();
  await expect(f.locator('.chart-download')).toContainText('81 行');
  await expect(f.getByRole('link', { name: '重新下载 CSV' })).toHaveAttribute(
    'href',
    /^blob:/,
  );
  await f.getByRole('button', { name: '3200 K', exact: true }).click();
  await f.getByRole('button', { name: '查看 CSV' }).click();
  const field = f.getByLabel('CSV 快照', { exact: true });
  const content = await field.inputValue();
  expect(content.split('\n')).toHaveLength(82);
  expect(content).toContain('610,true,560,6504,');
  expect(content).not.toContain('610,true,560,3200,');
  await expect(field).toBeFocused();
  expect(
    await field.evaluate(
      (e: HTMLTextAreaElement) => e.selectionEnd - e.selectionStart,
    ),
  ).toBe(content.length);
  await page.screenshot({
    path: 'artifacts/scientific-display/iframe-recovery.png',
  });
  await f.getByRole('button', { name: '关闭', exact: true }).click();
  await f.getByRole('button', { name: '导出 CSV' }).click();
  await f.getByRole('button', { name: '查看 CSV' }).click();
  expect(await field.inputValue()).toContain('610,true,560,3200,');
});

test('CSV retry survives scrubbing and expires on figure change', async ({
  page,
}) => {
  await page.goto('/?fig=cmf');
  const first = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 CSV' }).click();
  const bytes = await readFile(await (await first).path());
  await page.locator('#lambda').fill('610');
  const second = page.waitForEvent('download');
  await page.getByRole('link', { name: '重新下载 CSV' }).click();
  expect((await readFile(await (await second).path())).equals(bytes)).toBe(
    true,
  );
  await page.locator('.figure-link[data-figure="blackbody"]').click();
  await expect(page.locator('.chart-download')).toBeHidden();
  await expect(page.locator('.chart-download a')).toHaveCount(0);
});

test('publication keeps scientific labels, a frozen spectrum and a safely editable caption', async ({
  page,
}) => {
  await page.goto('/?fig=blackbody&display=srgb');
  await page.locator('#temperature').fill('6504');
  await page.getByRole('button', { name: '出版图版' }).click();
  const plate = page.getByRole('dialog', { name: '出版图版' });
  const image = plate.locator('img');
  const download = async (type: string) => {
    const pending = page.waitForEvent('download');
    await plate
      .getByRole('button', { name: '下载 ' + type, exact: true })
      .click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe(
      'chromatic-volume-blackbody.' + type.toLowerCase(),
    );
    return readFile(await file.path());
  };
  await plate.getByLabel('纸面').selectOption('dark');
  await plate.getByLabel('图版宽度').selectOption('3');
  const caption = plate.getByLabel('图注', { exact: true });
  await caption.fill('D65 与黑体 <6504 K> & xy');
  await caption.press('Tab');
  await expect
    .poll(() => image.evaluate((e: HTMLImageElement) => e.naturalWidth))
    .toBe(3600);
  const svg = (await download('SVG')).toString();
  expect(svg).toContain('CIE 1960 uv');
  expect(svg).toContain('0.00383');
  expect(svg).toContain('0.9082');
  expect(svg).toContain('0.8960');
  expect(svg).toContain('D65 与黑体 &lt;6504 K&gt; &amp; xy');
  expect(svg).toContain('<linearGradient');
  expect(svg).toContain('<path');
  expect(svg).not.toContain('<script');
  const png = await download('PNG');
  expect(png.readUInt32BE(16)).toBe(3600);
  const pdf = await download('PDF');
  expect(pdf.subarray(0, 8).toString()).toBe('%PDF-1.6');
  expect(
    pdf.includes(Buffer.from('/Width 3600 /Height ' + png.readUInt32BE(20))),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(plate).toHaveCount(0);
  await expect(page.locator('#temperature')).toHaveValue('6504');
  await expect(page.locator('.figure-host canvas')).toHaveAttribute(
    'data-lambda',
    '610',
  );
});

test('publication preserves live gamut percentages and the in-page mouse mapping', async ({
  page,
}) => {
  await page.goto('/?fig=cie1931');
  await page.locator('#gamut-cycle').fill('2');
  await page.getByRole('button', { name: 'xy', exact: true }).click();
  const canvas = page.locator('.figure-host canvas');
  await expect(canvas).toHaveAttribute('data-plane', 'xy');
  const bounds = (await canvas.boundingBox())!;
  const read = async () => {
    await page.mouse.move(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    );
    return page.locator('.figure-readout').innerText();
  };
  const original = await read();
  await page.getByRole('button', { name: '出版图版' }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载 SVG' }).click();
  const svg = await readFile(await (await pending).path(), 'utf8');
  expect(svg).toContain('99.44%');
  expect(svg).toContain('87.76%');
  expect(svg).toContain('Adobe RGB (1998)');
  expect(svg).toContain('Display P3');
  expect(svg).toContain('data:image/png;base64,');
  await page.keyboard.press('Escape');
  expect(await read()).toBe(original);
});

test('new figure choices and back navigation retain presentation and display overrides', async ({
  page,
}) => {
  await page.goto('/?fig=transfer&display=srgb&mode=present');
  const picker = page.getByRole('combobox', { name: '选择图例' });
  await picker.selectOption('tonemap');
  await expect(page).toHaveURL(/fig=tonemap&display=srgb&mode=present/);
  await page.getByRole('button', { name: '退出演示' }).click();
  await expect(page).toHaveURL(/fig=tonemap&display=srgb$/);
  await page.goBack();
  await expect(page.getByRole('button', { name: '退出演示' })).toBeVisible();
  await expect(picker).toHaveValue('transfer');
  await page.getByRole('link', { name: '拍摄', exact: true }).click();
  await expect(page).toHaveURL(/fig=blackbody&display=srgb&mode=present/);
  await expect(page.locator('.reading-strip')).toBeVisible();
});

test('the phone keeps the cursor readings visible while adjusting curve controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?fig=transfer');
  const strip = page.locator('.reading-strip');
  const picker = page.getByLabel('突出曲线', { exact: true });
  await picker.scrollIntoViewIfNeeded();
  await picker.selectOption('pq');
  await page.locator('#exposure').fill('1');
  await expect(strip).toBeInViewport({ ratio: 1 });
  await expect(strip).toContainText('0.6542');
  const nav = await page.locator('.stage-nav').boundingBox();
  const live = await strip.boundingBox();
  expect(live!.y).toBeGreaterThanOrEqual(nav!.y + nav!.height - 1);
  await expect(picker).toBeInViewport();
});

test('a 3D experiment link carries presentation and the actual A and B identifiers', async ({
  page,
}) => {
  await page.goto('/?fig=oklab&display=srgb');
  await page.getByRole('button', { name: '对照黄与蓝' }).click();
  await page.getByRole('button', { name: '演示模式' }).click();
  await page.getByRole('button', { name: '导出', exact: true }).click();
  const link = await page
    .getByRole('link', { name: '打开实验链接' })
    .getAttribute('href');
  expect(new URL(link!).searchParams.get('mode')).toBe('present');
  await page.goto(link!);
  await expect(page.getByRole('button', { name: '退出演示' })).toBeVisible();
  const strip = page.locator('.reading-strip');
  await expect(strip).toContainText('#721');
  await expect(strip).toContainText('#9');
  await expect(strip).toContainText('101.723');
});

test('copying a chart CSV preserves the download and offers manual selection when clipboard access fails', async ({
  page,
}) => {
  await page.goto('/?fig=blackbody');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 CSV' }).click();
  const original = await readFile(await (await pending).path(), 'utf8');
  // Isolate clipboard access to this page. Never change the host clipboard.
  const probe = await page.evaluateHandle(() => {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    let text = '';
    let denied = false;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        async writeText(value: string) {
          if (denied)
            throw new DOMException('Clipboard unavailable', 'NotAllowedError');
          text = value;
        },
      },
    });
    return {
      read: () => text,
      block: () => {
        denied = true;
      },
      restore() {
        if (previous) Object.defineProperty(navigator, 'clipboard', previous);
        else Reflect.deleteProperty(navigator, 'clipboard');
      },
    };
  });
  try {
    await page.locator('#temperature').fill('6504');
    const copy = page.getByRole('button', { name: '复制 CSV' });
    await copy.click();
    await expect(page.locator('.csv-notice')).toHaveText('已复制 CSV。');
    expect(await probe.evaluate((value) => value.read())).toBe(
      original.slice(1),
    );
    await probe.evaluate((value) => value.block());
    await copy.click();
    const dialog = page.getByRole('dialog', { name: '查看 CSV 快照' });
    await expect(dialog).toContainText('手动复制');
    await expect(dialog.getByRole('textbox')).toHaveValue(
      original.slice(1).replaceAll('\r\n', '\n'),
    );
  } finally {
    await probe.evaluate((value) => value.restore());
    await probe.dispose();
  }
});

test('reference wavelength numbers have distinct ink boxes after switching to D65', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?fig=cie1931');
  await page.locator('#gamut-cycle').fill('2');
  const plot = page.locator('.figure-host canvas');
  await expect(plot).toHaveAttribute('data-gamut', 'a98rgb-linear');
  // Canvas text has no DOM box. Observe this single drawing context for
  // one redraw and use the browser's own ink metrics, including alignment.
  const capture = await plot.evaluateHandle((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d')!;
    const native = ctx.fillText;
    const boxes: {
      label: string;
      left: number;
      right: number;
      top: number;
      bottom: number;
    }[] = [];
    ctx.fillText = function (label, x, y, width) {
      if (label === '520' || label === '540') {
        const m = ctx.measureText(label);
        boxes.push({
          label,
          left: x - m.actualBoundingBoxLeft,
          right: x + m.actualBoundingBoxRight,
          top: y - m.actualBoundingBoxAscent,
          bottom: y + m.actualBoundingBoxDescent,
        });
      }
      native.call(ctx, label, x, y, width);
    };
    return { boxes, restore: () => Reflect.deleteProperty(ctx, 'fillText') };
  });
  try {
    await page.getByLabel('读数位置').selectOption('d65');
    await expect
      .poll(() => capture.evaluate((r) => r.boxes.length))
      .toBeGreaterThanOrEqual(2);
    const [a, b] = await capture.evaluate((r) => r.boxes.slice(-2));
    expect([a.label, b.label]).toEqual(['520', '540']);
    expect(
      a.right <= b.left ||
        b.right <= a.left ||
        a.bottom <= b.top ||
        b.bottom <= a.top,
    ).toBe(true);
  } finally {
    await capture.evaluate((r) => r.restore());
    await capture.dispose();
  }
});

test('editing a plate after a resize retains the original pixel experiment', async ({
  page,
}) => {
  await page.goto('/?fig=bit-depth');
  await expect(page.locator('.figure-host canvas')).toHaveAttribute(
    'data-painted',
    /\d+/,
  );
  await page.getByRole('button', { name: '出版图版' }).click();
  const imageData = async () => {
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: '下载 SVG', exact: true }).click();
    const source = await readFile(await (await pending).path(), 'utf8');
    const pixels = source.match(/data:image\/png;base64,[\w+/=]+/)?.[0];
    expect(pixels).toBeDefined();
    return pixels;
  };
  const original = await imageData();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('纸面', { exact: true }).selectOption('dark');
  expect((await imageData()) === original).toBe(true);
});

test('nearby whites leave at least two labelled ticks on both equal-unit axes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?fig=blackbody&display=srgb');
  const zoom = page.locator('.white-zoom canvas');
  await expect(zoom).toHaveAttribute('data-painted', /\d+/);
  const counts = await zoom.evaluateHandle((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')!;
    const original = ctx.fillText;
    const u = new Set<string>(),
      v = new Set<string>();
    ctx.fillText = function (text, x, y, width) {
      if (/^0\.\d+$/.test(text)) {
        if (ctx.textAlign === 'center') u.add(text);
        if (ctx.textAlign === 'right') v.add(text);
      }
      original.call(ctx, text, x, y, width);
    };
    return { u, v, restore: () => Reflect.deleteProperty(ctx, 'fillText') };
  });
  try {
    await page.getByRole('button', { name: '6504 K', exact: true }).click();
    await expect
      .poll(() => counts.evaluate((r) => Math.min(r.u.size, r.v.size)))
      .toBeGreaterThanOrEqual(2);
  } finally {
    await counts.evaluate((r) => r.restore());
    await counts.dispose();
  }
});
