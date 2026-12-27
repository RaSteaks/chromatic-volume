import { expect, test, type Page } from '@playwright/test';
import { defaultState } from '../../src/model';

async function exportPng(page: Page, name?: string) {
  const next = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出对比图' }).click();
  const download = await next;
  if (name) await download.saveAs(`artifacts/share-and-drawing/${name}.png`);
  return (await page
    .locator('.export-feedback a[target="_blank"]')
    .getAttribute('href'))!;
}

test('explicit display survives figure history, page changes and reloads with the same clipping counts', async ({
  page,
}) => {
  await page.goto('/?fig=cie1931&display=p3');
  const canvas = page.locator('canvas').first();
  const display = (await canvas.getAttribute('data-display'))!;
  const hueCount = display === 'p3' ? 'Oklab 0/41' : 'Oklab 6/41';
  const dwgCount =
    display === 'p3' ? '530 个目标点超出 Display P3' : '582 个目标点超出 sRGB';
  await page.locator('.figure-link[data-figure="hue-lines"]').click();
  await expect(page).toHaveURL('/?fig=hue-lines&display=p3');
  await expect(page.locator('.figure-readout')).toContainText(hueCount);
  await page.reload();
  await expect(page.locator('.figure-readout')).toContainText(hueCount);

  await page.locator('.figure-link[data-figure="ap1"]').click();
  await expect(page).toHaveURL('/?fig=ap1&display=p3');
  await page.locator('.figure-link[data-figure="dwg"]').click();
  await expect(page).toHaveURL('/?fig=dwg&display=p3');
  await expect(page.locator('.model-status')).toContainText(dwgCount);
  await page.goBack();
  await expect(page).toHaveURL('/?fig=ap1&display=p3');
  await page.goForward();
  await expect(page).toHaveURL('/?fig=dwg&display=p3');
  await page.reload();
  await expect(canvas).toHaveAttribute('data-display', display);
  await expect(page.locator('.model-status')).toContainText(dwgCount);
});

test('mobile, stage and reference links carry only the explicit gamut', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?fig=cmf&display=srgb&sample=365');
  await expect(page.locator('.figure-reference')).toHaveAttribute(
    'href',
    '/?fig=luther&display=srgb',
  );
  const picker = page.getByRole('combobox', { name: '选择图例' });
  await picker.selectOption('optimal');
  await expect(page).toHaveURL('/?fig=optimal&display=srgb');
  await picker.selectOption('pointer');
  await expect(page).toHaveURL('/?fig=pointer&display=srgb');
  await page.getByRole('link', { name: '调色', exact: true }).click();
  await expect(page).toHaveURL('/?fig=workspace&display=srgb');
  // A local sRGB preference must not become a URL override.
  await page.goto('/?fig=cie1931');
  await picker.selectOption('hue-lines');
  await expect(page).toHaveURL('/?fig=hue-lines');
});

test('replaying and resharing a v1 Y′CbCr experiment keeps its target and comparison definitions', async ({
  page,
  baseURL,
}) => {
  const url = new URL('/', baseURL);
  const legacy = {
    ...defaultState(),
    v: 1,
    source: 'srgb',
    target: 'ycbcr709',
    compare: 'ycbcr709',
  };
  url.searchParams.set('state', JSON.stringify(legacy));
  await page.goto(url.href);
  await page.locator('.advanced > summary').click();
  await expect(page.locator('#target')).toHaveValue('ycbcr-srgb');
  await expect(page.locator('#compare')).toHaveValue('ycbcr-srgb');
  await expect(page.locator('.volume-heading').first()).toContainText(
    'sRGB 编码 / BT.709 矩阵',
  );
  await page.locator('#sample-index').fill('365');
  await page.locator('#sample-index').press('Tab');
  const coords = page.locator('#coordinate-values dd');
  await expect(coords).toHaveText(['0.5000', '0.0000', '0.0000']);
  const shared = await exportPng(page);
  await page.goto(shared);
  await expect(coords).toHaveText(['0.5000', '0.0000', '0.0000']);
  await page.locator('.advanced > summary').click();
  await page.locator('#target').selectOption('ycbcr709');
  await expect(coords).toHaveText(['0.4502', '0.0000', '0.0000']);
});

for (const capability of ['native', 'srgb-only'] as const) {
  test(`standalone export retains explicit P3 and the inspected Look on a ${capability} browser`, async ({
    page,
  }) => {
    if (capability === 'srgb-only') {
      // Limit the missing CSS capability to this test's isolated browser context.
      await page.addInitScript(() => {
        const supports = CSS.supports.bind(CSS);
        CSS.supports = (property: string, value?: string) => {
          if ((value ?? property).includes('color(display-p3 ')) return false;
          return value === undefined
            ? supports(property)
            : supports(property, value);
        };
      });
    }
    // The suite pins the local preference to sRGB. Only the explicit request can retain P3.
    await page.goto('/?fig=oklab&display=p3');
    await page.locator('.advanced > summary').click();
    await page.locator('#source').selectOption('p3');
    await page.locator('#target').selectOption('srgb');
    const status = page.locator('.model-status');
    const canvas = page.locator('.volume-panel canvas').first();
    const display =
      capability === 'srgb-only'
        ? 'srgb'
        : await page.evaluate(() => {
            const probe = document.createElement('canvas');
            probe.style.color = 'color(display-p3 1 0 0)';
            const ctx = probe.getContext('2d', { colorSpace: 'display-p3' });
            return probe.style.color &&
              ctx?.getContextAttributes?.().colorSpace === 'display-p3'
              ? 'p3'
              : 'srgb';
          });
    const clipping =
      display === 'p3'
        ? '· 0 个目标点超出 Display P3 显示范围'
        : '· 477 个目标点超出 sRGB 显示范围';
    await expect(canvas).toHaveAttribute('data-display', display);
    await expect(status).toContainText(clipping);
    const shared = new URL(await exportPng(page, `p3-original-${capability}`));
    expect(shared.searchParams.get('display')).toBe('p3');
    await page.goto(shared.href);
    await expect(canvas).toHaveAttribute('data-display', display);
    await expect(status).toContainText(clipping);
    await page.locator('.advanced > summary').click();
    await exportPng(page, `p3-reopened-${capability}`);
    await page.locator('#target').selectOption('stages');
    const stage = page.locator('li[data-stage="crosstalk"] .compact-stage');
    await stage.click();
    await page.locator('#param-ab').fill('0.5');
    const values = page.locator('#stage-values');
    const before = await values.innerText();
    await expect(page.locator('#look-space')).toHaveValue('dwg-intermediate');
    expect(before).toBe('0.4724 / 0.2285 / 0.2225 → 0.5094 / 0.1916 / 0.2225');
    const look = new URL(await exportPng(page));
    expect(look.searchParams.get('display')).toBe('p3');
    await page.goto(look.href);
    await expect(stage).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#param-ab')).toHaveValue('0.5');
    await expect(values).toHaveText(before);
  });
}

test('HDR exports frame physical samples together and retain full extrapolations on request', async ({
  page,
}) => {
  await page.goto('/?fig=dwg&display=srgb');
  await page.locator('.advanced > summary').click();
  await page.locator('#target').selectOption('jzazbz');
  await page.locator('#sample-index').fill('9'); // DWG blue is an excluded sample.
  await page.locator('#sample-index').press('Tab');
  await expect(page.locator('#conversion-warning')).toContainText('输入域外');
  await page.getByRole('button', { name: '适合全部点' }).click();
  await expect
    .poll(async () => Number(await page.locator('#zoom').inputValue()))
    .toBeLessThan(0.01);
  const modes = page.getByLabel('PNG 导出样本', { exact: true });
  await expect(modes).toHaveValue('in-domain');
  async function checkImage(prefix: string) {
    return page
      .locator('.export-feedback a[download]')
      .evaluate(async (link: HTMLAnchorElement, prefix) => {
        const img = new Image();
        img.src = link.href;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const spans = [40, 840].map((x) => {
          const pixels = ctx.getImageData(x, 92, 740, 640).data;
          let min = 740,
            max = -1;
          for (let i = 0; i < pixels.length; i += 4) {
            const r = pixels[i],
              g = pixels[i + 1],
              b = pixels[i + 2];
            // Highly saturated sample pixels exclude guide labels, selection rings and overlays.
            if (Math.max(r, g, b) - Math.min(r, g, b) < 130) continue;
            const col = (i / 4) % 740;
            min = Math.min(min, col);
            max = Math.max(max, col);
          }
          return Math.max(0, max - min + 1);
        });
        ctx.font = '13px sans-serif';
        const width = Math.floor(ctx.measureText(prefix).width);
        const actual = ctx.getImageData(40, 873, width, 20).data;
        ctx.fillStyle = '#161616';
        ctx.fillRect(40, 873, width + 2, 20);
        ctx.fillStyle = '#a3a3a3';
        ctx.fillText(prefix, 40, 887);
        const ref = ctx.getImageData(40, 873, width, 20).data;
        return { spans, label: actual.every((v, i) => v === ref[i]) };
      }, prefix);
  }
  await exportPng(page, 'hdr-in-domain');
  const domain = await checkImage(
    'Jzazbz 域内 546/729 · 已省略 183 个域外样本 · 两侧共用缩放 · 选中 #9（域外，未绘制）',
  );
  expect(domain.label).toBe(true);
  for (const width of domain.spans) expect(width).toBeGreaterThan(100);
  await modes.selectOption('all');
  const full = await exportPng(page, 'hdr-all');
  const all = await checkImage('完整点阵 · 183 点超出 Jzazbz 输入域');
  expect(all.label).toBe(true);
  expect(all.spans[0]).toBeLessThan(10);
  await page.goto(full);
  await expect(modes).toHaveValue('all');
});

test('8-bit and 10-bit band readouts match backing pixels at fractional device scales', async ({
  browser,
  baseURL,
}) => {
  for (const dpr of [1, 1.25, 1.5, 1.75, 2]) {
    const page = await browser.newPage({
      baseURL,
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: dpr,
    });
    try {
      await page.goto('/?fig=bit-depth&display=srgb');
      const canvas = page.locator('.figure-host canvas');
      for (const [mode, levels] of [
        ['放大对比', [27, 101]],
        ['原样显示', [27, 28]],
      ] as const) {
        await page.getByRole('button', { name: mode, exact: true }).click();
        await expect(page.locator('.figure-readout')).toContainText(
          `8-bit 行 ${levels[0]} 级，10-bit 行 ${levels[1]} 级`,
        );
        const actual = await canvas.evaluate((c: HTMLCanvasElement) => {
          const ctx = c.getContext('2d')!,
            scale = ctx.getTransform().a;
          const x0 = Math.round(70 * scale),
            end = Math.round((c.clientWidth - 24) * scale);
          const h = Math.min(70, (c.clientHeight - 230) / 2);
          return [0, 1].map((i) => {
            const pixels = ctx.getImageData(
              x0,
              Math.floor((30 + i * (h + 24) + h / 2) * scale),
              end - x0,
              1,
            ).data;
            const colors = new Set<string>();
            for (let k = 0; k < pixels.length; k += 4)
              colors.add(pixels.slice(k, k + 3).join(','));
            return colors.size;
          });
        });
        expect(actual, `DPR ${dpr}, ${mode}`).toEqual(levels);
      }
    } finally {
      await page.close();
    }
  }
});

test('the complete Minimal AgX strip label fits on desktop and phone', async ({
  page,
}) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?fig=tonemap');
    const canvas = page.locator('.figure-host canvas[data-painted]');
    const ink = await canvas.evaluate((c: HTMLCanvasElement) => {
      const ctx = c.getContext('2d')!;
      const pixels = ctx.getImageData(0, c.height - 28, 120, 14).data;
      const columns = new Set<number>();
      for (let i = 0; i < pixels.length; i += 4) {
        // The last label is green. The actual ramp beside it is neutral.
        if (pixels[i + 1] - pixels[i] > 14) columns.add((i / 4) % 120);
      }
      ctx.save();
      ctx.font = '10px -apple-system, "PingFang SC", sans-serif';
      const expected = ctx.measureText('Minimal AgX').width;
      ctx.restore();
      return {
        start: Math.min(...columns),
        width: Math.max(...columns) - Math.min(...columns) + 1,
        expected,
      };
    });
    expect(ink.start).toBeGreaterThanOrEqual(3);
    expect(ink.width).toBeGreaterThanOrEqual(Math.floor(ink.expected) - 2);
    if (width === 390)
      await canvas.screenshot({
        path: 'artifacts/share-and-drawing/tonemap-mobile.png',
      });
  }
});
