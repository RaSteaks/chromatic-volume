import { expect, test, type Page } from '@playwright/test';

/** Sample the actual canvas backing store, independent of device pixel ratio. */
function pixelsAt(page: Page, ...positions: [number, number][]) {
  return page
    .locator('.figure-host canvas')
    .evaluate((canvas: HTMLCanvasElement, points) => {
      const ctx = canvas.getContext('2d')!;
      return points.map(([x, y]) =>
        [
          ...ctx.getImageData(
            Math.floor(x * canvas.width),
            Math.floor(y * canvas.height),
            1,
            1,
          ).data,
        ].slice(0, 3),
      );
    }, positions);
}

test('adaptation keeps fixation and returns to a genuinely neutral test field', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/?fig=chromatic-adaptation');
  const status = page.getByRole('status');
  const field = () => pixelsAt(page, [0.56, 0.5], [0.5, 0.5]);
  await expect.poll(field).toEqual([
    [150, 150, 150],
    [36, 36, 36],
  ]);
  await page.getByRole('button', { name: '开始适应' }).click();
  await expect.poll(field).toEqual([
    [224, 123, 67],
    [36, 36, 36],
  ]);
  const canvas = page.locator('.figure-host canvas');
  const exposureBounds = await canvas.boundingBox();
  await page.screenshot({
    path: 'artifacts/perception/chromatic-adaptation.png',
  });
  await page.clock.fastForward(20000);
  await expect(status).toContainText('灰场观察中');
  await expect.poll(field).toEqual([
    [150, 150, 150],
    [36, 36, 36],
  ]);
  expect(await canvas.boundingBox()).toEqual(exposureBounds);

  await page.getByRole('button', { name: '青蓝', exact: true }).click();
  await page.getByRole('button', { name: '开始适应' }).click();
  await expect.poll(field).toEqual([
    [51, 161, 203],
    [36, 36, 36],
  ]);
  await page.getByRole('button', { name: '提前切到灰场' }).click();
  await expect.poll(field).toEqual([
    [150, 150, 150],
    [36, 36, 36],
  ]);
  await page.getByRole('button', { name: '中性灰对照' }).click();
  await page.getByRole('button', { name: '开始适应' }).click();
  await expect(status).toHaveText('保持注视十字');
  await expect.poll(field).toEqual([
    [150, 150, 150],
    [36, 36, 36],
  ]);

  // Leaving mid-exposure must not start the observation stage on the next figure.
  await page.getByRole('link', { name: '同时明度对比', exact: true }).click();
  await page.clock.fastForward(21000);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '同时明度对比',
  );
  await page.goBack();
  await expect(status).toHaveText('准备就绪');

  // A full navigation may restore this document from the browser's back/forward cache.
  await page.getByRole('button', { name: '开始适应' }).click();
  await page.getByRole('link', { name: '交付', exact: true }).click();
  await page.goBack();
  await expect(page.getByRole('button', { name: '开始适应' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      canvas.evaluate(
        (c: HTMLCanvasElement) =>
          c.width === Math.round(c.clientWidth * Math.min(devicePixelRatio, 2)),
      ),
    )
    .toBe(true);
});

test('losing sight of the fixation mark interrupts exposure and restarting requires a full interval', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.clock.install();
  await page.goto('/?fig=chromatic-adaptation');
  const start = page.getByRole('button', { name: '开始适应' });
  const status = page.getByRole('status');
  const canvas = page.locator('.figure-host canvas');
  const fixation = page.locator('.fixation-point');
  await start.click();
  await expect(status).toHaveText('保持注视十字');
  await page.clock.fastForward(9000);
  // Some of the canvas is still onscreen, but the fixation mark has scrolled out.
  await canvas.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    window.scrollBy(0, rect.top + rect.height * 0.6);
  });
  await expect(canvas).toBeInViewport();
  await expect(fixation).not.toBeInViewport();
  await expect(status).toHaveText('注视已中断，可重新开始');
  await page.clock.fastForward(21000);
  await expect(start).toBeVisible();

  await start.click();
  await expect(status).toHaveText('保持注视十字');
  // Scrolling the cross back into view queues a native intersection update.
  // Let that update reach the experiment before advancing its virtual timer.
  await expect(fixation).toBeInViewport({ ratio: 1 });
  await page.clock.fastForward(19000);
  await expect(status).toHaveText('保持注视十字');
  await page.clock.fastForward(1000);
  await expect(status).toContainText('灰场观察中');
});

test('matching a patch survives changing the surround and resets to identical codes', async ({
  page,
}) => {
  await page.goto('/?fig=simultaneous-contrast');
  const samples = async () =>
    (
      await pixelsAt(
        page,
        [0.28, 0.48],
        [0.72, 0.48],
        [0.16, 0.46],
        [0.84, 0.46],
      )
    ).map(([red]) => red);
  await expect.poll(samples).toEqual([128, 128, 46, 206]);
  await page.screenshot({
    path: 'artifacts/perception/simultaneous-contrast.png',
  });
  const match = page.getByRole('slider', { name: '右块灰码' });
  await match.fill('160');
  await expect.poll(samples).toEqual([128, 160, 46, 206]);
  await page.getByRole('button', { name: '统一背景' }).click();
  await expect.poll(samples).toEqual([128, 160, 96, 96]);
  await expect(page.locator('.figure-readout')).toContainText('0.3515');
  await page.getByRole('button', { name: '恢复相同灰码' }).click();
  await expect(match).toHaveValue('128');
  await expect.poll(samples).toEqual([128, 128, 96, 96]);
});

test('luminance discrimination scores the rendered brighter side and resets when conditions change', async ({
  page,
}) => {
  await page.goto('/?fig=luminance-discrimination');
  const readout = page.locator('.figure-readout');
  const status = page.getByRole('status');
  const canvas = page.locator('.figure-host canvas');
  const next = page.getByRole('button', { name: '下一轮' });
  const firstChoice = page.getByRole('button', { name: '左侧较亮' });
  await expect(canvas).toHaveAttribute('data-painted', /\d+/);
  await expect(next).toBeDisabled();
  await expect(readout).toContainText('10000.00');
  for (let round = 1; round <= 6; round++) {
    await expect(status).toContainText(`第 ${round} / 6 轮`);
    await expect(readout).not.toContainText(/左侧|右侧/);
    const [left, right] = await pixelsAt(page, [0.28, 0.48], [0.72, 0.48]);
    expect([left[0], right[0]].sort((a, b) => a - b)).toEqual([216, 231]);
    const brighter = left[0] > right[0] ? '左' : '右';
    const darker = brighter === '左' ? '右' : '左';
    // Submit one deliberately wrong answer, using only the painted patches as the oracle.
    const answer = round === 2 ? darker : brighter;
    const response = page.getByRole('button', { name: answer + '侧较亮' });
    await response.press('Enter');
    await expect(response).toBeDisabled();
    await expect(status).toContainText(
      `${round === 2 ? '答错了' : '答对了'}，${brighter}侧较亮`,
    );
    if (round < 6) {
      const painted = await canvas.getAttribute('data-painted');
      await expect(next).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(firstChoice).toBeFocused();
      await expect(canvas).not.toHaveAttribute('data-painted', painted!);
    }
  }
  await expect(readout).toContainText('本组答对 5 / 6 轮');
  await page.screenshot({ path: 'artifacts/perception/hdr-luminance.png' });
  await expect(page.getByRole('button', { name: '再做一组' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(firstChoice).toBeFocused();
  await expect(readout).toContainText('尚未作答');
  await page.getByRole('button', { name: '1', exact: true }).click();
  await expect(readout).toContainText('9907.06');
  await expect
    .poll(async () =>
      (await pixelsAt(page, [0.28, 0.48], [0.72, 0.48]))
        .map(([r]) => r)
        .sort((a, b) => a - b),
    )
    .toEqual([230, 231]);
  await page.getByRole('button', { name: '左侧较亮' }).click();
  await page.getByRole('combobox', { name: '目标亮端' }).selectOption('100');
  await expect(status).toContainText('第 1 / 6 轮');
  await expect(readout).toContainText('尚未作答');
  await expect(readout).toContainText('100.23');
  await page.getByRole('combobox', { name: '目标亮端' }).selectOption('0.1');
  await expect(readout).toContainText('0.1009');
  await expect(readout).toContainText('0.0972');
  await expect(readout).toContainText('ΔL = 0.0037 nit');
});

test('the xy mixture uses luminance weights and reaches both original lights', async ({
  page,
}) => {
  await page.goto('/?fig=light-mixture');
  const cells = page.locator('.figure-readout .readout-grid :is(th,td)');
  const share = page.getByRole('slider', { name: '第二光源占总亮度' });
  // Independent anchors from the CIE 1931 2° colour-matching values at 460 and 610 nm.
  await expect(cells).toHaveText([
    '光源',
    'x',
    'y',
    '相对 Y',
    '460 nm',
    '0.1440',
    '0.0297',
    '0.20',
    '混合光',
    '0.1866',
    '0.0546',
    '0.20',
    '610 nm',
    '0.6658',
    '0.3340',
    '0.20',
  ]);
  await page.screenshot({ path: 'artifacts/perception/light-mixture.png' });
  await share.fill('0');
  await expect(cells.nth(9)).toHaveText('0.1440');
  await expect(cells.nth(10)).toHaveText('0.0297');
  await share.fill('100');
  await expect(cells.nth(9)).toHaveText('0.6658');
  await expect(cells.nth(10)).toHaveText('0.3340');
  await page.getByRole('button', { name: 'A / D65' }).click();
  await expect(cells.nth(9)).toHaveText('0.3127');
  await expect(cells.nth(10)).toHaveText('0.3290');
  await expect(page.locator('.figure-readout')).toContainText(
    '均在 sRGB 显示范围内',
  );
});

test('phone figure selector reaches the experiments and keeps the answers in view', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?fig=transfer');
  const figures = page.getByRole('combobox', { name: '选择图例' });
  await figures.selectOption('luminance-discrimination');
  const left = page.getByRole('button', { name: '左侧较亮' });
  await expect(left).toBeInViewport();
  await left.click();
  await expect(page.getByRole('button', { name: '下一轮' })).toBeEnabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: 'artifacts/perception/hdr-mobile.png',
    fullPage: true,
  });
  await page.getByRole('link', { name: '调色', exact: true }).click();
  await figures.selectOption('chromatic-adaptation');
  await expect(page.getByRole('button', { name: '开始适应' })).toBeVisible();
  await figures.selectOption('simultaneous-contrast');
  await expect(page.getByRole('slider', { name: '右块灰码' })).toBeVisible();
});
