import { fullSizeCube } from '../fixtures/cube';
import { expect, test, type Page } from '@playwright/test';
import { colorTargets } from '../../src/targets';
import { defaultState } from '../../src/model';
import { stateUrl } from '../../src/state';

/** Open the workbench on its signature figure, with the 高级 drawer open. */
async function ready(page: Page) {
  await page.goto('/?fig=oklab');
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-points',
    '729',
  );
  await openAdvanced(page);
}
const openAdvanced = (page: Page) =>
  page.locator('.advanced > summary').click();
async function image(page: Page, index: number) {
  return page
    .locator('canvas')
    .nth(index)
    .evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
}
async function changeRange(page: Page, id: string, value: string) {
  await page.locator(`#${id}`).fill(value);
}

// Headless WebKit can choose a reload on Back. Exercise the retained-document
// lifecycle explicitly so the input and animation checks also cover a cache hit.
async function restoreCachedDocument(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(
      new PageTransitionEvent('pagehide', { persisted: true }),
    );
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    );
  });
}

test('renders just the workbench and all available target models', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await ready(page);
  await expect(page.locator('header')).toHaveCount(0);
  await expect(page.locator('.hero,.guide,.presets')).toHaveCount(0);
  // Guidance: one reading line above the canvases.
  await expect(page.locator('.figure-reading')).toContainText(
    '源画布是 sRGB 的 9×9×9 均匀采样点阵',
  );
  for (const target of colorTargets) {
    await page.locator('#target').selectOption(target.id);
    await expect(page.locator('canvas').last()).toHaveAttribute(
      'data-model',
      target.id,
    );
    await expect(page.locator('.volume-heading')).toContainText([
      '源：sRGB',
      `目标：${target.name}`,
    ]);
    await expect(page.locator('#coordinate-values')).not.toContainText(
      'Infinity',
    );
    await expect(page.locator('canvas').last()).toHaveAttribute(
      'data-points',
      '729',
    );
  }
  expect(errors).toEqual([]);
  await page.locator('#target').selectOption('oklab');
  await expect(page.locator('canvas').last()).toHaveAttribute(
    'data-model',
    'oklab',
  );
  await page.screenshot({ path: 'artifacts/desktop.png', fullPage: true });
});
test('cached volume panels retain picking and synchronized pointer rotation', async ({
  page,
}) => {
  await ready(page);
  const canvas = page.locator('canvas').first();
  await page.getByRole('link', { name: 'CIE 色度图', exact: true }).click();
  await expect(page.locator('.figure-host canvas')).toHaveAttribute(
    'data-painted',
    /\d+/,
  );
  await page.goBack();
  await expect(canvas).toHaveAttribute('data-points', '729');
  await restoreCachedDocument(page);
  await canvas.scrollIntoViewIfNeeded();
  const before = (await canvas.getAttribute('data-camera'))!;
  const box = (await canvas.boundingBox())!;
  const sample = page.locator('#sample-number');
  const originalSample = await sample.innerText();
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 - 4 } });
  await expect(sample).not.toHaveText(originalSample);
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width * 0.5 + 45,
    box.y + box.height * 0.5,
    { steps: 8 },
  );
  await page.mouse.up();
  await expect(canvas).not.toHaveAttribute('data-camera', before);
  const after = (await canvas.getAttribute('data-camera'))!;
  expect(Number(after.split(',')[0])).toBeLessThan(
    Number(before.split(',')[0]),
  );
  await expect(page.locator('canvas').last()).toHaveAttribute(
    'data-camera',
    after,
  );
  await canvas.press('ArrowRight');
  await expect(canvas).not.toHaveAttribute('data-camera', after);
  await canvas.press('Home');
  await expect(canvas).toHaveAttribute('data-camera', '0.785,0.570,1.000');
  await canvas.press('+');
  await expect(page.locator('#zoom')).toHaveValue('1.1');
});

for (const viewport of [
  { width: 1496, height: 788 },
  { width: 390, height: 844 },
]) {
  test(`scrubbing AWG4 keeps the source image, slider and readout stationary at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/?fig=awg4');
    const target = page.locator('.volume-panel canvas').last();
    const progress = page.getByRole('slider', { name: '映射进度' });
    const legend = page.locator('.overlay-legend');
    await expect(target).toHaveAttribute('aria-description', /a 0\.4/);
    await progress.scrollIntoViewIfNeeded();
    await progress.focus();
    const layout = () =>
      page
        .locator(
          '.volume-panel canvas, #strength, #sample-index, #coordinate-values',
        )
        .evaluateAll((nodes) =>
          nodes.map((node) => {
            const rect = node.getBoundingClientRect();
            return [rect.x, rect.y, rect.width, rect.height];
          }),
        );
    const initial = await layout();
    const sourceImage = await image(page, 0);
    const targetImage = await image(page, 1);
    for (const [key, value] of [
      ['ArrowLeft', '0.99'],
      ['Home', '0'],
      ['ArrowRight', '0.01'],
      ['End', '1'],
    ]) {
      await progress.press(key);
      await expect(progress).toHaveValue(value);
      await expect(legend).toBeVisible();
      await expect(legend).toContainText('映射至 100% 时显示');
      if (value === '1') {
        await expect(target).toHaveAttribute('aria-description', /a 0\.4/);
      } else {
        await expect(target).toHaveAttribute(
          'aria-description',
          value === '0' ? /R 1/ : /过渡示意/,
        );
        expect((await image(page, 1)) === targetImage).toBe(false);
      }
      expect(await layout()).toEqual(initial);
      expect((await image(page, 0)) === sourceImage).toBe(true);
    }
  });
}

test('sRGB identity matches pixels; Oklab changes geometry and reports exact coordinates', async ({
  page,
}) => {
  await ready(page);
  await expect(page.locator('#coordinate-values')).toContainText('0.6280');
  await page.locator('#target').selectOption('srgb');
  await expect
    .poll(async () => (await image(page, 0)) === (await image(page, 1)))
    .toBe(true);
  await page.locator('#target').selectOption('oklab');
  await expect
    .poll(async () => (await image(page, 0)) !== (await image(page, 1)))
    .toBe(true);
  await page.getByLabel('采样点', { exact: true }).fill('1');
  await page.getByLabel('采样点', { exact: true }).press('Tab');
  await expect(page.locator('#input-values')).toHaveText(
    '0.0000 / 0.0000 / 0.0000',
  );
  await changeRange(page, 'strength', '0');
  await expect(page.locator('.canvas-caption').last()).toContainText(
    '图形插值 0%',
  );
});
test('custom stages alter output, bypass and zero strength restore it', async ({
  page,
}) => {
  await ready(page);
  await page.locator('#target').selectOption('stages');
  await changeRange(page, 'param-redGreen', '1.7');
  await expect
    .poll(async () => (await image(page, 0)) !== (await image(page, 1)))
    .toBe(true);
  await page.getByLabel('启用色彩饱和度', { exact: true }).uncheck();
  await expect(page.locator('#param-redGreen')).toBeDisabled();
  await expect
    .poll(async () => (await image(page, 0)) === (await image(page, 1)))
    .toBe(true);
  await page.getByLabel('启用色彩饱和度', { exact: true }).check();
  await page.getByRole('button', { name: '后移', exact: true }).click();
  await expect(page.locator('.compact-stage-list li').nth(1)).toHaveAttribute(
    'data-stage',
    'saturation',
  );
  await changeRange(page, 'strength', '0');
  await expect
    .poll(async () => (await image(page, 0)) === (await image(page, 1)))
    .toBe(true);
});
test('Look edits refresh both filtered panels and keep pinned lattice indices', async ({
  page,
}) => {
  await ready(page);
  await page.locator('#density').selectOption('13');
  await page.locator('#target').selectOption('stages');
  await page.locator('#preserve').uncheck();
  await changeRange(page, 'param-redGreen', '1.5');
  await page.locator('#pin-sample').click();
  await page.locator('.sample-chip[aria-label="绿"]').click();
  await page.locator('#isolation').selectOption('display');
  const panels = page.locator('.volume-panel canvas');
  const count = () =>
    panels.evaluateAll((items) =>
      items.map((item) => Number(item.getAttribute('data-points'))),
    );
  // The same adjustment in DWG is measured after decoding back to the canvas.
  await expect.poll(count).toEqual([1316, 1316]);
  await page.locator('#look-space').selectOption('srgb');
  // With red–green scaled by 1.5 in sRGB, 68 of the 169 R/G pairs clip on each blue layer.
  await expect.poll(count).toEqual([884, 884]);
  const left = await image(page, 0);
  const right = await image(page, 1);
  expect(left === right).toBe(false);

  await changeRange(page, 'strength', '0');
  await expect.poll(count).toEqual([0, 0]);
  await expect(page.locator('#hidden-points')).toContainText('#2029、#157');
  await changeRange(page, 'strength', '1');
  await expect.poll(count).toEqual([884, 884]);
  expect((await image(page, 0)) === left).toBe(true);
  expect((await image(page, 1)) === right).toBe(true);

  await changeRange(page, 'param-redGreen', '1');
  await expect.poll(count).toEqual([0, 0]);
  await page.locator('#isolation').selectOption('all');
  await expect.poll(count).toEqual([2197, 2197]);
  await expect(page.locator('#hidden-points')).toBeHidden();
  expect((await image(page, 0)) === (await image(page, 1))).toBe(true);
});

test('a mixed LUT updates its endpoint when replacing or reinterpreting the file', async ({
  page,
}) => {
  await ready(page);
  await page.locator('#target').selectOption('lut');
  await expect(page.locator('.model-inspector')).not.toContainText('null');
  for (const side of ['输入', '输出']) {
    await page
      .getByLabel(`LUT ${side}色域`, { exact: true })
      .selectOption('srgb-linear');
    await page
      .getByLabel(`LUT ${side} Gamma`, { exact: true })
      .selectOption('linear');
  }
  const load = async (name: string, row: string) => {
    await page.locator('#lut-file').setInputFiles({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from(['LUT_3D_SIZE 2', ...Array(8).fill(row)].join('\n')),
    });
    await expect(page.locator('.geometry-note')).toContainText(name);
  };
  await page.locator('.sample-chip[aria-label="黑"]').click();
  await changeRange(page, 'strength', '0.5');
  await load('red.cube', '0.5 0 0');
  const swatch = page.locator('.flat-swatch').last();
  const raw = page.locator('#coordinate-values dd');
  // Half of 0.5 linear light gives sRGB code 137 on the black sample.
  await expect(swatch).toHaveCSS('background-color', 'rgb(137, 0, 0)');
  await page.locator('#lut-diagnostics > summary').click();
  await expect(page.locator('#lut-diagnostics')).toContainText(
    '原表每通道 8 个节点',
  );
  await load('green.cube', '0 0.5 0');
  await expect(swatch).toHaveCSS('background-color', 'rgb(0, 137, 0)');
  const gamma = page.getByLabel('LUT 输出 Gamma', { exact: true });
  await gamma.selectOption('gamma22');
  await expect(swatch).toHaveCSS('background-color', 'rgb(0, 93, 0)');
  await changeRange(page, 'strength', '0');
  await expect(swatch).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(raw).toHaveText(['0.0000', '0.5000', '0.0000']);
  await gamma.selectOption('');
  await expect(page.locator('.empty-target')).toBeVisible();
  await expect(raw).toHaveText(['—', '—', '—']);
  await changeRange(page, 'strength', '1');
  await expect(raw).toHaveText(['—', '—', '—']);
  await gamma.selectOption('linear');
  await expect(swatch).toHaveCSS('background-color', 'rgb(0, 188, 0)');
  await load('black.cube', '0 0 0');
  await gamma.selectOption('bt1886');
  // Black level 1 at white levels 100 and 200 produces Y=0.01 and 0.005.
  await changeRange(page, 'lutOutput-black', '1');
  await expect(swatch).toHaveCSS('background-color', 'rgb(25, 25, 25)');
  await changeRange(page, 'lutOutput-white', '200');
  await expect(swatch).toHaveCSS('background-color', 'rgb(16, 16, 16)');
  await expect(raw).toHaveText(['0.0000', '0.0000', '0.0000']);
  await changeRange(page, 'strength', '0');
  await expect(swatch).toHaveCSS('background-color', 'rgb(0, 0, 0)');
});

test('a slice through the current sample keeps its precise plane across edits and replay', async ({
  page,
}) => {
  await ready(page);
  await page.locator('.sample-chip[aria-label="蓝"]').click();
  const through = page.getByRole('button', { name: '取当前源色' });
  const status = page.locator('.section-controls [role="status"]');
  const hue = page.locator('#slice-h');
  const lightness = page.locator('#slice-l');
  await page.locator('#slice-mode').selectOption('hue');
  await through.click();
  await expect(status).toContainText('源 0.3132 / 输出 0.3132');
  // The slice shortens both panels. Green and magenta occupy the highest
  // and lowest corners of the default sRGB projection.
  const source = page.locator('.volume-panel canvas').first();
  await expect
    .poll(() =>
      source.evaluate((canvas: HTMLCanvasElement) => {
        const pixels = canvas
          .getContext('2d')!
          .getImageData(0, 0, canvas.width, canvas.height).data;
        let green = 0,
          magenta = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i] === 0 && pixels[i + 1] === 255 && pixels[i + 2] === 0)
            green++;
          if (pixels[i] === 255 && pixels[i + 1] === 0 && pixels[i + 2] === 255)
            magenta++;
        }
        return Math.min(green, magenta);
      }),
    )
    .toBeGreaterThan(4);
  expect(Number(await hue.inputValue())).toBeCloseTo(264.052022616, 8);
  await hue.press('ArrowLeft');
  expect(Number(await hue.inputValue())).toBeCloseTo(263.052022616, 8);
  await page.locator('#slice-mode').selectOption('lightness');
  await through.click();
  expect(Number(await lightness.inputValue())).toBeCloseTo(0.452013718, 8);
  await lightness.press('ArrowRight');
  expect(Number(await lightness.inputValue())).toBeCloseTo(0.453013718, 8);
  await page.locator('#density').selectOption('13');
  await page.locator('#sample-index').fill('1241');
  await page.locator('#sample-index').press('Tab');
  await page.locator('#slice-mode').selectOption('hue');
  await through.click();
  await page.getByRole('button', { name: '导出', exact: true }).click();
  const link = await page.locator('.download-dialog a').getAttribute('href');
  await page.goto(link!);
  await expect(hue).toBeVisible();
  expect(Number(await hue.inputValue())).toBeCloseTo(359.169416398, 8);
  await page.locator('#slice-mode').selectOption('lightness');
  expect(Number(await lightness.inputValue())).toBeCloseTo(0.453013718, 8);
});

test('a pending LUT cannot overwrite a newer choice after the inspector remounts', async ({
  page,
}) => {
  await ready(page);
  await page.locator('#target').selectOption('lut');
  // Hold only this file's read. The real parser and hashing still run.
  const resume = await page
    .locator('#lut-file')
    .evaluateHandle((input: HTMLInputElement) => {
      const transfer = new DataTransfer();
      transfer.items.add(
        new File(
          [['LUT_3D_SIZE 2', ...Array(8).fill('1 0 0')].join('\n')],
          'older.cube',
        ),
      );
      input.files = transfer.files;
      const file = input.files[0];
      const read = file.arrayBuffer.bind(file);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      file.arrayBuffer = async () => {
        await gate;
        return read();
      };
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return release;
    });
  await page
    .getByLabel('LUT 输出 Gamma', { exact: true })
    .selectOption('linear');
  await expect(page.locator('.lut-feedback')).toContainText('正在读取');
  await page.locator('#lut-file').setInputFiles({
    name: 'newer.cube',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      ['LUT_3D_SIZE 2', ...Array(8).fill('0 1 0')].join('\n'),
    ),
  });
  await expect(page.locator('.geometry-note')).toContainText('newer.cube');
  await resume.evaluate(async (release) => {
    release();
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
  });
  await resume.dispose();
  await expect(page.locator('.geometry-note')).toContainText('newer.cube');
});

test('LUT loading has empty, error and successful target states', async ({
  page,
}) => {
  await ready(page);
  await page.locator('#target').selectOption('lut');
  await page
    .getByLabel('LUT 输入色域', { exact: true })
    .selectOption('srgb-linear');
  await page.getByLabel('LUT 输入 Gamma', { exact: true }).selectOption('srgb');
  await page
    .getByLabel('LUT 输出色域', { exact: true })
    .selectOption('srgb-linear');
  await page.getByLabel('LUT 输出 Gamma', { exact: true }).selectOption('srgb');
  await expect(page.locator('.empty-target')).toBeVisible();
  await page.locator('#lut-file').setInputFiles({
    name: 'bad.cube',
    mimeType: 'text/plain',
    buffer: Buffer.from('LUT_3D_SIZE 2\n0 0 0'),
  });
  await expect(page.locator('.lut-feedback')).toContainText('采样数量不符');
  const swap =
    'LUT_3D_SIZE 2\n0 0 0\n0 1 0\n1 0 0\n1 1 0\n0 0 1\n0 1 1\n1 0 1\n1 1 1';
  await page.locator('#lut-file').setInputFiles({
    name: 'swap.cube',
    mimeType: 'text/plain',
    buffer: Buffer.from(swap),
  });
  await expect(page.locator('.empty-target')).toBeHidden();
  await expect(page.locator('#coordinate-values')).toContainText('1.0000');
  await expect(page.locator('#coordinate-values dd').nth(0)).toHaveText(
    '0.0000',
  );
  await expect(page.locator('#coordinate-values dd').nth(1)).toHaveText(
    '1.0000',
  );
});
test('preview automatically presents the paired volumes without a device shell', async ({
  page,
}) => {
  await page.goto('/preview');
  await expect(page.locator('.preview-page')).toHaveAttribute(
    'data-ready',
    'true',
  );
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-points',
    '729',
  );
  await expect(page.locator('canvas').last()).toHaveAttribute(
    'data-points',
    '729',
  );
  await expect(page.locator('iframe, button, input, select')).toHaveCount(0);
  await restoreCachedDocument(page);
  const camera = await page
    .locator('canvas')
    .first()
    .getAttribute('data-camera');
  await expect(page.locator('canvas').first()).not.toHaveAttribute(
    'data-camera',
    camera!,
  );
  await page.screenshot({ path: 'artifacts/preview.png', fullPage: true });
});
test('can run inside a cross-origin iframe', async ({ page }) => {
  await page.goto('/');
  const source = new URL('/?fig=oklab&embed=1', page.url());
  source.hostname = source.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
  await page.setContent(
    `<iframe title="外部嵌入" src="${source.href}" width="1000" height="800"></iframe>`,
  );
  const frame = page.frameLocator('iframe');
  await expect(
    frame.getByRole('heading', { name: 'sRGB 在 Oklab 中' }),
  ).toBeVisible();
  await frame.locator('.advanced > summary').click();
  await frame.locator('#target').selectOption('lab');
  await expect(
    frame.getByText('目标：CIELAB · D50', { exact: true }),
  ).toBeVisible();
});
test('mobile, reduced motion, parameter restore and malformed state recovery', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const state = defaultState();
  state.target = 'hsl';
  state.density = 5;
  await page.goto(stateUrl(state, test.info().project.use.baseURL!));
  await expect(page.getByText('目标：HSL', { exact: true })).toBeVisible();
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-points',
    '125',
  );
  await openAdvanced(page);
  await page.getByLabel('目标模型', { exact: true }).selectOption('oklab');
  await expect(page.getByRole('button', { name: '自动旋转' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await expect(page.locator('canvas').last()).toHaveAttribute(
    'data-model',
    'oklab',
  );
  await page.screenshot({ path: 'artifacts/mobile.png', fullPage: true });
  await page.goto('/?state=broken');
  await expect(page.locator('.toast')).toContainText('分享参数无效');
  await expect(
    page.getByText('目标：ACEScct · AP1', { exact: true }),
  ).toBeVisible();
});
test('exports the actual comparison as a PNG', async ({ page }) => {
  await ready(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出对比图' }).click();
  const result = await download;
  expect(result.suggestedFilename()).toBe('chromatic-volume.png');
  await result.saveAs('artifacts/export.png');
});

test('source selection resamples colors, coordinates, display and URL state', async ({
  page,
}) => {
  await ready(page);
  await page.getByLabel('采样点', { exact: true }).fill('325');
  await page.getByLabel('采样点', { exact: true }).press('Tab');
  const original = await image(page, 0);
  const originalCoords = await page.locator('#coordinate-values').innerText();
  await page.getByLabel('源色彩空间').selectOption('p3');
  await expect(page.getByText('源：Display P3', { exact: true })).toBeVisible();
  await expect
    .poll(() => page.locator('#coordinate-values').innerText())
    .not.toBe(originalCoords);
  await expect.poll(() => image(page, 0)).not.toBe(original);
  await page.screenshot({
    path: 'artifacts/source-desktop.png',
    fullPage: true,
  });
  await page.locator('#target').selectOption('p3');
  await expect
    .poll(async () => (await image(page, 0)) === (await image(page, 1)))
    .toBe(true);
  await page.getByLabel('源色彩空间').selectOption('acescc');
  await page.getByLabel('采样点', { exact: true }).fill('1');
  await page.getByLabel('采样点', { exact: true }).press('Tab');
  await expect(page.locator('#input-values')).toContainText('-0.3584');
  await page.getByLabel('采样密度').selectOption('5');
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-points',
    '125',
  );
  await expect(page.locator('#input-values')).toContainText('-0.3584');
  const state = defaultState();
  state.source = 'rec2020';
  state.target = 'lab';
  await page.goto(stateUrl(state, test.info().project.use.baseURL!));
  await expect(page.getByLabel('源色彩空间')).toHaveValue('rec2020');
  await expect(
    page.getByText('源：Rec.2020 · Gamma 2.4', { exact: true }),
  ).toBeVisible();
  await openAdvanced(page);
  await page.getByRole('button', { name: '恢复默认', exact: true }).click();
  await expect(page.getByLabel('源色彩空间')).toHaveValue('dwg-intermediate');
  await expect(page.getByLabel('目标模型', { exact: true })).toHaveValue(
    'acescct',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('源色彩空间').selectOption('prophoto');
  await page.getByLabel('目标模型', { exact: true }).selectOption('oklab');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: 'artifacts/source-mobile.png',
    fullPage: true,
  });
});

test('LUT requires explicit contracts and uses matching plot coordinates', async ({
  page,
}) => {
  await ready(page);
  await page.locator('#target').selectOption('lut');
  const fixture =
    'LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1';
  await page.locator('#lut-file').setInputFiles({
    name: 'identity.cube',
    mimeType: 'text/plain',
    buffer: Buffer.from(fixture),
  });
  await expect(page.locator('.empty-target')).toBeVisible();
  await expect(page.locator('.empty-target')).toContainText('指定 LUT');
  for (const side of ['输入', '输出']) {
    await page
      .getByLabel(`LUT ${side}色域`, { exact: true })
      .selectOption('srgb-linear');
    await page
      .getByLabel(`LUT ${side} Gamma`, { exact: true })
      .selectOption('gamma24');
  }
  await expect(page.locator('.empty-target')).toBeHidden();
  await expect(page.getByLabel('绘图空间')).toHaveValue('oklab');
  await expect
    .poll(async () => (await image(page, 0)) === (await image(page, 1)))
    .toBe(true);
  await page.getByLabel('绘图空间').selectOption('xyz-d65');
  await expect(page.locator('canvas').first()).toHaveAttribute(
    'data-plot',
    'xyz-d65',
  );
  await expect(page.locator('canvas').last()).toHaveAttribute(
    'data-plot',
    'xyz-d65',
  );
  await page
    .getByLabel('LUT 输出 Gamma', { exact: true })
    .selectOption('bt1886');
  await page.getByLabel('LUT 输出黑位 cd/m²', { exact: true }).fill('0.1');
  await expect
    .poll(async () => (await image(page, 0)) !== (await image(page, 1)))
    .toBe(true);
  await page.getByLabel('处理强度', { exact: true }).fill('0');
  await expect
    .poll(async () => (await image(page, 0)) === (await image(page, 1)))
    .toBe(true);
  await page.getByLabel('处理强度', { exact: true }).fill('1');
  await page.getByLabel('源色彩空间').selectOption('p3');
  await expect(page.locator('.model-status')).toContainText('DOMAIN');
  await page.screenshot({
    path: 'artifacts/lut-managed-desktop.png',
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await expect
    .poll(() =>
      page
        .locator('canvas')
        .last()
        .evaluate((canvas: HTMLCanvasElement) => {
          const data = canvas
            .getContext('2d')!
            .getImageData(0, 0, canvas.width, canvas.height).data;
          let colored = 0;
          for (let i = 0; i < data.length; i += 4)
            if (
              Math.max(data[i], data[i + 1], data[i + 2]) -
                Math.min(data[i], data[i + 1], data[i + 2]) >
              40
            )
              colored++;
          return colored;
        }),
    )
    .toBeGreaterThan(100);
  await page.screenshot({
    path: 'artifacts/lut-managed-mobile.png',
    fullPage: true,
  });
});

for (const size of [33, 65] as const) {
  test(`imports and evaluates a full ${size}-point LUT`, async ({ page }) => {
    await ready(page);
    await page.locator('#target').selectOption('lut');
    for (const side of ['输入', '输出']) {
      await page
        .getByLabel(`LUT ${side}色域`, { exact: true })
        .selectOption('srgb-linear');
      await page
        .getByLabel(`LUT ${side} Gamma`, { exact: true })
        .selectOption('gamma24');
    }
    await page.locator('#lut-file').setInputFiles({
      name: `verified-${size}.cube`,
      mimeType: 'text/plain',
      buffer: Buffer.from(fullSizeCube(size)),
    });
    await expect(page.locator('.empty-target')).toBeHidden();
    await expect(page.locator('.geometry-note')).toContainText(`${size}³`);
    await expect(page.locator('.geometry-note')).toContainText(
      size === 33 ? '35,937' : '274,625',
    );
    const values = page.locator('#coordinate-values dd');
    await expect(values.nth(0)).toHaveText('0.1000');
    await expect(values.nth(1)).toHaveText('0.2000');
    await expect(values.nth(2)).toHaveText('0.6500');
    await page.getByLabel('采样密度').selectOption('5');
    await page.getByLabel('采样点', { exact: true }).fill('101');
    await page.getByLabel('采样点', { exact: true }).press('Tab');
    await expect(values.nth(2)).toHaveText('0.6500');
    await expect(page.locator('.geometry-note')).toContainText(
      size === 33 ? '35,937' : '274,625',
    );
    await page.locator('#lut-file').setInputFiles({
      name: 'truncated.cube',
      mimeType: 'text/plain',
      buffer: Buffer.from(`LUT_3D_SIZE ${size}\n0 0 0`),
    });
    await expect(page.locator('.lut-feedback')).toContainText('采样数量不符');
    await expect(page.locator('.geometry-note')).toContainText(
      `verified-${size}.cube`,
    );
    await page.screenshot({
      path: `artifacts/lut-${size}.png`,
      fullPage: true,
    });
  });
}

test('scientific view exposes flat swatches, equal axes, interpolation and camera profiles', async ({
  page,
}) => {
  await ready(page);
  await expect(page.getByLabel('严格等比例', { exact: true })).toBeChecked();
  await expect(page.getByLabel('无光照点色', { exact: true })).toBeChecked();
  const pureRed = () =>
    page
      .locator('canvas')
      .first()
      .evaluate((canvas: HTMLCanvasElement) => {
        const pixels = canvas
          .getContext('2d')!
          .getImageData(0, 0, canvas.width, canvas.height).data;
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels[i] === 255 && pixels[i + 1] === 0 && pixels[i + 2] === 0)
            count++;
        return count;
      });
  const flatCount = await pureRed();
  expect(flatCount).toBeGreaterThan(20);
  await page.getByLabel('无光照点色', { exact: true }).uncheck();
  await expect.poll(pureRed).toBeLessThan(flatCount);
  await page.getByLabel('无光照点色', { exact: true }).check();
  await expect(page.locator('.flat-swatch').first()).toHaveCSS(
    'background-color',
    'rgb(255, 0, 0)',
  );
  await page.locator('#target').selectOption('lut');
  await page.locator('#lut-file').setInputFiles({
    name: 'nonlinear.cube',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      'LUT_3D_SIZE 2\n0 0 0\n0 0 0\n0 0 0\n1 0 0\n0 0 0\n0 0 1\n0 1 0\n1 1 1',
    ),
  });
  await page
    .getByLabel('LUT 输出色域', { exact: true })
    .selectOption('srgb-linear');
  await page
    .getByLabel('LUT 输出 Gamma', { exact: true })
    .selectOption('gamma24');
  await page.getByLabel('采样点', { exact: true }).fill('365');
  await page.getByLabel('采样点', { exact: true }).press('Tab');
  for (let i = 0; i < 11; i++) {
    await page
      .getByLabel('LUT 输入编码预设', { exact: true })
      .selectOption(String(i));
    await expect(page.locator('.empty-target')).toBeHidden();
    await expect(page.locator('#lut-input-values')).not.toContainText('NaN');
  }
  await page.getByLabel('LUT 输入编码预设', { exact: true }).selectOption('1');
  await expect(page.getByLabel('LUT 输入色域', { exact: true })).toHaveValue(
    'camera-arri4',
  );
  await expect(page.getByLabel('LUT 输入 Gamma', { exact: true })).toHaveValue(
    'logc4',
  );
  const tetra = await page.locator('#coordinate-values').innerText();
  await page
    .getByLabel('LUT 插值方式', { exact: true })
    .selectOption('trilinear');
  await expect(page.locator('#coordinate-values')).not.toHaveText(tetra);
  await page
    .getByLabel('LUT 插值方式', { exact: true })
    .selectOption('tetrahedral');
  await page.screenshot({
    path: 'artifacts/scientific-camera-desktop.png',
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: 'artifacts/scientific-camera-mobile.png',
    fullPage: true,
  });
});
