import { expect, test, type Locator, type Page } from '@playwright/test';
import { colorSources } from '../../src/targets';

test('an extended HSL coordinate survives display clipping and exposes the outgoing eight-bit channels', async ({
  page,
}) => {
  await page.goto('/?fig=oklab&display=srgb');
  await page.locator('.advanced > summary').click();
  await page.locator('#source').selectOption('p3');
  await page.locator('#target').selectOption('hsl');
  const sample = page.locator('#sample-index');
  await sample.fill('649'); // Red vertex of the 9³ source lattice.
  await sample.press('Tab');
  await expect(page.locator('#coordinate-values')).toContainText('152.3457');
  await expect(page.locator('#display-encoding')).toContainText(
    '1.0931 / -0.2267 / -0.1501 → 8-bit 255 / 0 / 0',
  );
  await page.locator('#source').selectOption('srgb');
  await expect(page.locator('#display-encoding')).toBeHidden();
});

async function sampleBitmap(page: Page, panel: Locator, sample: number) {
  const input = page.locator('#sample-index');
  await input.fill(String(sample));
  await input.press('Tab');
  return panel.evaluate(async (canvas: HTMLCanvasElement) => {
    // Sample selection and layout changes repaint on the next animation frame.
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
    return canvas.toDataURL();
  });
}

test('native morph only exposes the axes and surface rings of a defined endpoint', async ({
  page,
}) => {
  await page.goto('/?fig=optimal');
  const right = page.locator('canvas').last();
  const progress = page.getByLabel('映射进度', { exact: true });
  await progress.fill('0');
  await expect(right).toHaveAttribute('aria-description', /R′ 1；G′ 1；B′ 1/);
  await expect(page.locator('#coordinate-label')).toContainText(
    '终点坐标 · Oklab',
  );
  const legend = page.locator('.overlay-legend');
  await expect(legend).toBeVisible();
  await expect(legend).toContainText('映射至 100% 时显示');
  await progress.fill('0.5');
  await expect(right).toHaveAttribute('aria-description', /过渡示意/);
  await expect(page.locator('.figure-reading')).toContainText('隐藏数值轴');
  await expect(legend).toBeVisible();
  await page.screenshot({ path: 'artifacts/science-fixes/morph.png' });
  await progress.fill('1');
  await expect(right).toHaveAttribute('aria-description', /a 0.4；L 1；b 0.4/);
  await expect(page.locator('.overlay-legend')).toContainText('矩形反射率');

  // The phone panels keep identical bitmap dimensions when the legend is
  // switched off. Compare actual drawing pixels independently of the legend.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.advanced > summary').click();
  const overlay = page.locator('#overlay-optimal');
  const pixels = () =>
    right.evaluate(async (canvas: HTMLCanvasElement) => {
      await new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      );
      return canvas.toDataURL();
    });
  for (const value of ['0', '0.5', '1']) {
    await progress.fill(value);
    const enabled = await pixels();
    await overlay.uncheck();
    expect((await pixels()) !== enabled).toBe(value === '1');
    await overlay.check();
  }
});

test('source-dependent readouts distinguish signal codes, identity and model domain', async ({
  page,
}) => {
  await page.goto('/?fig=ycbcr');
  await page.locator('.advanced > summary').click();
  const sample = page.locator('#sample-index');
  await sample.fill('365');
  await sample.press('Tab');
  await expect(page.locator('#coordinate-values dd')).toHaveText([
    '0.5000',
    '0.0000',
    '0.0000',
  ]);
  await page.getByRole('button', { name: '正视', exact: true }).click();
  const chromaView = page.getByRole('button', {
    name: '色度平面',
    exact: true,
  });
  const progress = page.getByRole('slider', { name: '映射进度' });
  await progress.fill('0.99');
  await expect(chromaView).toBeVisible();
  await expect(chromaView).toBeDisabled();
  await progress.fill('1');
  await chromaView.click();
  await expect(page.locator('canvas').last()).toHaveAttribute(
    'data-camera',
    /^0\.000,-1\.571,/,
  );
  await page.locator('#source').selectOption('p3');
  await page.locator('#target').selectOption('srgb');
  await sample.fill('649');
  await sample.press('Tab');
  await expect(page.locator('.figure-highlight')).toContainText('Display P3');
  await expect(page.locator('.figure-highlight')).not.toContainText('恒等');
  await expect(page.locator('#coordinate-values dd')).toHaveText([
    '1.0931',
    '-0.2267',
    '-0.1501',
  ]);
  await expect(page.locator('.model-status')).toContainText(
    '477 个目标点超出 sRGB',
  );
  await page.locator('#target').selectOption('p3');
  await expect(page.locator('.figure-highlight')).toContainText('恒等');
  await page.locator('#source').selectOption('dwg-linear');
  await page.locator('#target').selectOption('zcam');
  await sample.fill('9'); // Saturated DWG blue has negative luminance.
  await sample.press('Tab');
  await expect(page.locator('#conversion-warning')).toContainText(
    'ZCAM 输入域外',
  );
  // AWG4 green has nonnegative XYZ and cone responses but lies outside the spectral hull.
  await page.locator('#source').selectOption('camera-arri4');
  await sample.fill('73');
  await sample.press('Tab');
  await expect(page.locator('#conversion-warning')).toContainText(
    'ZCAM 输入域外',
  );
  await expect(page.locator('#conversion-warning')).not.toContainText(
    '目标转换存在颜色损失',
  );
  await sample.fill('729');
  await sample.press('Tab');
  await expect(page.locator('#conversion-warning')).toBeHidden();
});

test('the chosen Look stage and final mix have independent sample readouts', async ({
  page,
}) => {
  await page.goto('/?fig=oklab');
  await page.locator('.advanced > summary').click();
  await page.locator('#target').selectOption('stages');
  await expect(page.locator('#look-space')).toHaveValue('dwg-intermediate');
  await page.locator('#look-space').selectOption('srgb');
  await page.locator('#param-redGreen').fill('1.5');
  await page.locator('#strength').fill('0');
  await expect(page.locator('#stage-values')).toContainText(
    '1.2500 / -0.2500 / 0.0000',
  );
  await expect(page.locator('#coordinate-values dd')).toHaveText([
    '1.0000',
    '0.0000',
    '0.0000',
  ]);
  await expect(page.locator('#sample-swatches .flat-swatch')).toHaveCount(2);
  await page.locator('#strength').fill('1');
  await expect(page.locator('#coordinate-values dd')).toHaveText([
    '1.2500',
    '-0.2500',
    '0.0000',
  ]);
  await expect(page.locator('#sample-swatches')).toContainText('超出 sRGB');
});

test('reopening a shared LUT restores the same mixed color after reattaching the file', async ({
  page,
}) => {
  const fixture = {
    name: 'constant.cube',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      ['LUT_3D_SIZE 2', ...Array(8).fill('2 0 0')].join('\n'),
    ),
  };
  await page.goto('/?fig=oklab');
  await page.locator('.advanced > summary').click();
  await page.locator('#target').selectOption('lut');
  await page.locator('#lut-file').setInputFiles(fixture);
  for (const side of ['输入', '输出']) {
    await page
      .getByLabel(`LUT ${side}色域`, { exact: true })
      .selectOption('srgb-linear');
    await page
      .getByLabel(`LUT ${side} Gamma`, { exact: true })
      .selectOption('linear');
  }
  await expect(page.locator('.model-status')).toContainText(
    '0 点进入 LUT 前被 DOMAIN 钳制 · 729 个目标点超出 sRGB',
  );
  await page.locator('#strength').fill('0.25');
  await page.locator('#sample-index').fill('1');
  await page.locator('#sample-index').press('Tab');
  const output = page.locator('.flat-swatch').last();
  // Black mixed 25% with linear (2,0,0) gives linear red 0.5 or sRGB code 188.
  await expect(output).toHaveCSS('background-color', 'rgb(188, 0, 0)');
  await page.getByRole('button', { name: '导出对比图' }).click();
  const url = await page
    .locator('.export-feedback a[target="_blank"]')
    .getAttribute('href');
  await page.goto(url!);
  await page.locator('#lut-file').setInputFiles(fixture);
  await expect(page.locator('#sample-index')).toHaveValue('1');
  await expect(page.locator('#strength')).toHaveValue('0.25');
  await expect(output).toHaveCSS('background-color', 'rgb(188, 0, 0)');
  await page.screenshot({ path: 'artifacts/science-fixes/lut-restored.png' });
});

test('metamerism reports stimulus and adapted chromaticities separately', async ({
  page,
}) => {
  await page.goto('/?fig=metamerism');
  await page.getByRole('button', { name: 'A 白炽灯' }).click();
  const cells = page.locator('.readout-grid :is(th,td)');
  await expect(cells).toHaveText([
    'xy 色度',
    '样本 1',
    '样本 2',
    'A 光源下',
    '0.4500, 0.3952',
    '0.4331, 0.4154',
    '适配到 D65 后',
    '0.3116, 0.3118',
    '0.2994, 0.3331',
  ]);
  await expect(page.locator('.figure-readout')).toContainText(
    '17.61（适配后，CIELAB D50）',
  );
  await page.screenshot({ path: 'artifacts/science-fixes/illuminant-a.png' });
  await page.getByRole('button', { name: 'D65 日光' }).click();
  await expect(page.locator('.figure-readout')).toContainText(
    'ΔE2000 = 0.0000',
  );
});

test('pixel and hue readouts distinguish mathematical values from the display result', async ({
  page,
}) => {
  for (const [gamut, count] of [
    ['srgb', 29],
    ['p3', 26],
  ] as const) {
    await page.goto(`/?fig=hue-lines&display=${gamut}`);
    await page.getByRole('button', { name: '黄', exact: true }).click();
    await expect(page.locator('.figure-readout')).toContainText(
      `CIELAB ${count}/41`,
    );
    await page.getByRole('button', { name: '蓝', exact: true }).click();
    await expect(page.locator('.figure-readout')).toContainText(
      `Oklab ${gamut === 'srgb' ? 6 : 0}/41`,
    );
  }
  await page.goto('/?fig=subsampling');
  const readout = page.locator('.figure-readout');
  await expect(readout).toContainText('裁剪 11 / 384 像素');
  await expect(readout).toContainText('0.01814');
  await page.getByRole('button', { name: '4:4:4' }).click();
  await expect(readout).toContainText('裁剪 0 / 384 像素');
  await page.setViewportSize({ width: 2200, height: 1000 });
  await page.goto('/?fig=bit-depth');
  await page.getByRole('button', { name: '原样显示' }).click();
  await expect(readout).toContainText('8-bit 行 27 级，10-bit 行 28 级');
  await page.getByRole('button', { name: '全范围 0–1' }).click();
  await expect(readout).toContainText('8-bit 行 243 级，10-bit 行 256 级');
});
test('wide-gamut framing includes imaginary primaries and both volume panels use one fit', async ({
  page,
}) => {
  await page.goto('/?fig=cie1931');
  await page.locator('#gamut-cycle').fill('8');
  await page.getByRole('button', { name: 'xy', exact: true }).click();
  const plot = page.locator('.figure-host canvas');
  await expect(plot).toHaveAttribute('aria-description', /y -0.2 至 1.1/);
  await page.getByRole('button', { name: '可见色度全图' }).click();
  await expect(plot).toHaveAttribute('aria-description', /y 0 至 0.9/);
  await page.getByRole('button', { name: '包含所选基色' }).click();
  await page.getByRole('button', { name: 'u′v′', exact: true }).click();
  await expect(plot).toHaveAttribute('aria-description', /v′ -0.8 至/);
  await page.goto('/?fig=dwg');
  await page.locator('.advanced > summary').click();
  await page.locator('#zoom').fill('1.65');
  const right = page.locator('canvas').last();
  const select = (n: number) => sampleBitmap(page, right, n);
  expect((await select(170)) === (await select(171))).toBe(true);
  await page.getByRole('button', { name: '适合全部点' }).click();
  expect((await select(170)) === (await select(171))).toBe(false);
  const cameras = await page
    .locator('canvas')
    .evaluateAll((cs) => cs.map((c) => c.dataset.camera));
  expect(cameras[0]).toBe(cameras[1]);
  await page.screenshot({ path: 'artifacts/science-fixes/dwg-fit.png' });
  // Extended DWG blue-magenta samples in Jzazbz can require a sub-percent scale.
  await page.locator('#target').selectOption('jzazbz');
  await page.getByRole('button', { name: '适合全部点' }).click();
  const zoom = page.locator('#zoom');
  await expect
    .poll(async () => Number(await zoom.inputValue()))
    .toBeLessThan(0.01);
  const fitted = Number(await zoom.inputValue());
  expect(fitted).toBeGreaterThan(0);
  await expect(page.locator('.model-status')).toContainText(
    '点超出 Jzazbz 输入域',
  );
  await page.getByRole('button', { name: '导出对比图' }).click();
  await page.goto(
    (await page
      .locator('.export-feedback a[target="_blank"]')
      .getAttribute('href'))!,
  );
  expect(Number(await zoom.inputValue())).toBeCloseTo(fitted, 10);
  await page.locator('.figure-link[data-figure="hsl-bicone"]').click();
  await expect(zoom).toHaveValue('1');
  const cameraAfterNavigation = await page
    .locator('canvas')
    .last()
    .getAttribute('data-camera');
  await page.reload();
  await expect(page.locator('canvas').last()).toHaveAttribute(
    'data-camera',
    cameraAfterNavigation!,
  );
  await expect(zoom).toHaveValue('1');
});

test('Fit All keeps the extreme samples visible after the drawer closes and respects manual zoom', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?fig=luv-lab');
  const drawer = page.locator('.advanced > summary');
  const zoom = page.locator('#zoom');
  const panels = page.locator('.volume-panel canvas');
  await drawer.click();
  await page.getByRole('button', { name: '适合全部点' }).click();
  await drawer.click();
  // These pairs previously landed outside the left and right panels respectively.
  // A visible selection moves the halo and changes pixels on that panel.
  for (const [i, a, b] of [
    [0, 9, 90],
    [1, 657, 73],
  ]) {
    const panel = panels.nth(i);
    expect(
      (await sampleBitmap(page, panel, a)) ===
        (await sampleBitmap(page, panel, b)),
    ).toBe(false);
  }
  const closedZoom = Number(await zoom.inputValue());
  await drawer.click();
  await expect
    .poll(async () => Number(await zoom.inputValue()))
    .toBeGreaterThan(closedZoom);
  await zoom.fill('0.8');
  await drawer.click();
  const left = panels.first();
  const width = () => left.evaluate((c: HTMLCanvasElement) => c.width);
  const previousWidth = await width();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect.poll(width).not.toBe(previousWidth);
  await expect(zoom).toHaveValue('0.8');
  await expect(left).toHaveAttribute('data-camera', /,0\.800$/);
});

test('Pointer export retains its legend and complete framing when the live canvas shrinks', async ({
  page,
}) => {
  await page.goto('/?fig=pointer&display=p3');
  await page.locator('.advanced > summary').click();
  const exportPlot = async () => {
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出对比图' }).click();
    const png = await downloaded;
    const pixels = await page
      .locator('.export-feedback a[download]')
      .evaluate(async (link: HTMLAnchorElement) => {
        const image = new Image();
        image.src = link.href;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        // A visible legend to the right of the gold line, below the plotted points.
        const legend = ctx.getImageData(864, 739, 690, 21).data;
        const ink = legend.filter((v, i) => i % 4 === 0 && v > 160).length;
        return { ink, bitmap: canvas.toDataURL() };
      });
    return { png, pixels };
  };
  const first = await exportPlot();
  expect(first.pixels.ink).toBeGreaterThan(100);
  await page.setViewportSize({ width: 1440, height: 770 });
  const second = await exportPlot();
  expect(first.pixels.bitmap === second.pixels.bitmap).toBe(true);
  await second.png.saveAs('artifacts/science-fixes/pointer-p3.png');
});

test('neutral OKLCH decodes to a displayable grey in the shared XYZ plot', async ({
  page,
}) => {
  await page.goto('/?fig=oklab');
  await page.locator('.advanced > summary').click();
  await page.locator('#target').selectOption('oklch');
  await page.locator('#plot').selectOption('xyz-d65');
  await page.locator('#sample-index').fill('365');
  await page.locator('#sample-index').press('Tab');
  await expect(page.locator('#coordinate-values dd').last()).toHaveText(
    '未定义',
  );
  await expect(page.locator('.flat-swatch').last()).toHaveCSS(
    'background-color',
    'rgb(128, 128, 128)',
  );
  await expect(page.locator('.model-status')).toContainText(
    '0 个目标点超出 sRGB',
  );
  await expect(page.locator('.model-status')).toContainText(
    '0 点在目标转换中损失颜色',
  );
  await page.screenshot({ path: 'artifacts/math-fixes/neutral-oklch.png' });
});

test('shared plots show target encoding loss instead of assuming color identity', async ({
  page,
}) => {
  await page.goto('/?fig=oklab');
  await page.locator('.advanced > summary').click();
  await page.getByLabel('源色彩空间').selectOption('p3');
  await page.locator('#target').selectOption('rec1886');
  await page.getByLabel('绘图空间').selectOption('xyz-d65');
  await expect(page.locator('#coordinate-values')).toContainText('1.0882');
  await expect(page.locator('#conversion-warning')).toBeVisible();
  await expect(page.locator('.model-status')).toContainText(
    '点在目标转换中损失颜色',
  );
  const images = () =>
    page
      .locator('canvas')
      .evaluateAll((canvases: HTMLCanvasElement[]) =>
        canvases.map((canvas) => canvas.toDataURL()),
      );
  await expect
    .poll(async () => {
      const [left, right] = await images();
      return left === right;
    })
    .toBe(false);
  await page.screenshot({
    path: 'artifacts/fix-color-loss.png',
    fullPage: true,
  });
  await page.locator('#target').selectOption('p3');
  await expect(page.locator('#conversion-warning')).toBeHidden();
  await expect(page.locator('.model-status')).toContainText(
    '0 点在目标转换中损失颜色',
  );
  await expect
    .poll(async () => {
      const [left, right] = await images();
      return left === right;
    })
    .toBe(true);

  // AP1 cannot encode every ProPhoto color with the normative ACEScc negative floor.
  await page.getByLabel('源色彩空间').selectOption('prophoto');
  await page.locator('#target').selectOption('acescc');
  await page.getByLabel('采样点', { exact: true }).fill('41');
  await page.getByLabel('采样点', { exact: true }).press('Tab');
  await expect(page.locator('#conversion-warning')).toBeVisible();
  const swatches = await page
    .locator('.flat-swatch')
    .evaluateAll((elements) =>
      elements.map((element) => getComputedStyle(element).backgroundColor),
    );
  expect(swatches[0]).not.toBe(swatches[1]);
});

test('ACEScc shadow readout and neutral HSL/HSV hue use the corrected conversions', async ({
  page,
}) => {
  await page.goto('/?fig=oklab');
  await page.locator('.advanced > summary').click();
  await page.getByLabel('源色彩空间').selectOption('p3');
  await page.locator('#target').selectOption('acescc');
  await page.getByLabel('采样密度').selectOption('13');
  await page.getByLabel('采样点', { exact: true }).fill('170');
  await page.getByLabel('采样点', { exact: true }).press('Tab');
  await expect(page.locator('#coordinate-values dd').nth(2)).toHaveText(
    '-0.3060',
  );
  await expect(page.locator('#conversion-warning')).toBeHidden();
  await page.screenshot({ path: 'artifacts/fix-acescc.png', fullPage: true });
  await page.getByLabel('采样密度').selectOption('9');
  await page.getByLabel('源色彩空间').selectOption('rec2020');
  await page.getByLabel('采样点', { exact: true }).fill('365');
  await page.getByLabel('采样点', { exact: true }).press('Tab');
  for (const id of ['hsl', 'hsv']) {
    await page.locator('#target').selectOption(id);
    await expect(page.locator('#coordinate-values dd').first()).toHaveText(
      '未定义',
    );
    await expect(page.locator('#coordinate-values dd').nth(1)).toHaveText(
      '0.0000',
    );
    await expect(page.locator('#conversion-warning')).toBeHidden();
  }
});

test('zero-strength teaching stages keep all source spaces coincident', async ({
  page,
}) => {
  await page.goto('/?fig=oklab');
  await page.locator('.advanced > summary').click();
  await page.locator('#target').selectOption('stages');
  await expect(page.getByLabel('绘图空间')).toHaveValue('dwg-intermediate');
  await expect(page.locator('#plot option[value="native"]')).toBeDisabled();
  await page.getByLabel('处理强度', { exact: true }).fill('0');
  for (const source of colorSources) {
    await page.getByLabel('源色彩空间').selectOption(source.id);
    await expect
      .poll(
        async () => {
          const [left, right] = await page
            .locator('canvas')
            .evaluateAll((canvases: HTMLCanvasElement[]) =>
              canvases.map((canvas) => canvas.toDataURL()),
            );
          return left === right;
        },
        { message: `${source.name} must stay coincident at zero strength` },
      )
      .toBe(true);
  }
  await page.getByLabel('源色彩空间').selectOption('srgb-linear');
  await page.screenshot({
    path: 'artifacts/fix-stage-bypass.png',
    fullPage: true,
  });
  await page.getByLabel('处理强度', { exact: true }).fill('1');
  await page.locator('#param-redGreen').fill('1.7');
  await expect
    .poll(async () => {
      const [left, right] = await page
        .locator('canvas')
        .evaluateAll((canvases: HTMLCanvasElement[]) =>
          canvases.map((canvas) => canvas.toDataURL()),
        );
      return left === right;
    })
    .toBe(false);
});

test('native and common plots expose numeric guides; export records its actual plot', async ({
  page,
}) => {
  await page.goto('/?fig=oklab');
  await page.locator('.advanced > summary').click();
  for (const [id, labels] of [
    ['lab', 'a* 100；L* 100；b* 100'],
    ['luv', 'u* 140；L* 100；v* 140'],
    ['oklch', 'C cos h 0.4；L 1；C sin h 0.4'],
    ['acescc', 'R 0.56；G 0.56；B 0.56'],
  ]) {
    await page.locator('#target').selectOption(id);
    await expect(page.locator('canvas').last()).toHaveAttribute(
      'aria-description',
      new RegExp(labels.replaceAll('*', '\\*')),
    );
  }
  await page.locator('#target').selectOption('lab');
  await page.screenshot({
    path: 'artifacts/fix-native-lab.png',
    fullPage: true,
  });
  await page.locator('#target').selectOption('oklab');
  await page.getByLabel('绘图空间').selectOption('xyz-d65');
  await page.getByLabel('严格等比例', { exact: true }).uncheck();
  await page.getByLabel('无光照点色', { exact: true }).uncheck();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出对比图' }).click();
  const result = await download;
  await result.saveAs('artifacts/fix-export-xyz.png');
  // Inspect the generated PNG itself: both plot captions and the all-mode view
  // metadata must occupy their reserved text bands, outside the point cloud.
  const textBands = await page
    .locator('.export-feedback a[download]')
    .evaluate(async (link: HTMLAnchorElement) => {
      const image = new Image();
      image.src = link.href;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return [
        [40, 68, 760, 18],
        [840, 68, 720, 18],
        [40, 821, 1520, 18],
      ].map(([x, y, width, height]) => {
        const pixels = context.getImageData(x, y, width, height).data;
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels[i] > 100 && pixels[i + 1] > 100 && pixels[i + 2] > 100)
            count++;
        return count;
      });
    });
  textBands.forEach((count) => expect(count).toBeGreaterThan(100));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: 'artifacts/fix-science-mobile.png',
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
