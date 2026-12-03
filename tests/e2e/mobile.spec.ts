import { expect, test, type Locator } from '@playwright/test';

test.use({
  hasTouch: true,
  isMobile: true,
  viewport: { width: 375, height: 667 },
});

test('the phone picker stays reachable from the readout and reveals the selected figure', async ({
  page,
}) => {
  await page.goto('/?fig=blackbody');
  await page.locator('.source-details > summary').tap();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  const picker = page.getByRole('combobox', { name: '选择图例' });
  await expect(picker).toBeInViewport();
  await picker.selectOption('cmf');
  await expect(
    page.getByRole('heading', { name: 'CIE 配色函数' }),
  ).toBeInViewport();
  await expect(page).toHaveURL(/fig=cmf$/);
  await page.goBack();
  await expect(picker).toHaveValue('blackbody');
  // A volume in the same menu uses a different page.
  await picker.selectOption('optimal');
  await expect(page.locator('.volume-panel canvas').last()).toHaveAttribute(
    'data-points',
    /\d+/,
  );
  await expect(picker).toHaveValue('optimal');
});

// Playwright exposes native taps. Replay the touch pointer sequence for directional
// drags and separately check WebKit's native panning policy on the actual target.
async function touchDrag(canvas: Locator, dx: number, dy: number) {
  const box = (await canvas.boundingBox())!;
  const start = {
    clientX: box.x + box.width / 2,
    clientY: box.y + box.height / 2,
  };
  const finger = {
    pointerType: 'touch',
    pointerId: 7,
    isPrimary: true,
    button: 0,
  };
  const end = { clientX: start.clientX + dx, clientY: start.clientY + dy };
  await canvas.dispatchEvent('pointerdown', {
    ...finger,
    ...start,
    buttons: 1,
  });
  await canvas.dispatchEvent('pointermove', { ...finger, ...end, buttons: 1 });
  await canvas.dispatchEvent('pointerup', { ...finger, ...end });
}

test('a tap or horizontal drag takes a spectrum reading and vertical movement preserves it', async ({
  page,
}) => {
  await page.goto('/?fig=cmf');
  const canvas = page.locator('canvas');
  await expect(canvas).toHaveAttribute('data-lambda', '520');
  await expect(canvas).toHaveCSS('touch-action', /pan-y/);
  await expect(canvas).toHaveCSS('touch-action', /pinch-zoom/);
  await canvas.tap({ position: { x: 82, y: 100 } });
  const wavelength = page.getByRole('slider', { name: '波长游标' });
  const selected = await wavelength.inputValue();
  expect(Number(selected)).toBeLessThan(450);
  await touchDrag(canvas, 2, -65);
  await expect(wavelength).toHaveValue(selected);
  await touchDrag(canvas, 75, 3);
  expect(Number(await wavelength.inputValue())).toBeGreaterThan(600);
});

test('volume touch orbits stay synchronized, vertical swipes leave the camera and sample alone', async ({
  page,
}) => {
  await page.goto('/?fig=oklab');
  const source = page.locator('.volume-panel canvas').first();
  const target = page.locator('.volume-panel canvas').last();
  await expect(source).toHaveAttribute('data-camera', /\d/);
  const camera = (await source.getAttribute('data-camera'))!;
  const sample = page.locator('#sample-number');
  const initialSample = await sample.innerText();
  const box = (await source.boundingBox())!;
  await source.tap({ position: { x: box.width / 2, y: box.height / 2 - 4 } });
  await expect(sample).not.toHaveText(initialSample);
  const picked = await sample.innerText();
  await touchDrag(source, 1, 70);
  await expect(source).toHaveAttribute('data-camera', camera);
  await expect(sample).toHaveText(picked);
  await touchDrag(source, 50, -5);
  await expect(source).not.toHaveAttribute('data-camera', camera);
  await expect(target).toHaveAttribute(
    'data-camera',
    (await source.getAttribute('data-camera'))!,
  );
  await expect(sample).toHaveText(picked);
});

test('rotation keeps equal drawing areas and the phone controls accessible in both orientations', async ({
  page,
}) => {
  await page.goto('/?fig=oklab');
  for (const size of [
    { width: 320, height: 568 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size);
    await expect(
      page.getByRole('combobox', { name: '选择图例' }),
    ).toBeVisible();
    await expect(page.locator('.target-sidebar')).toBeHidden();
    const canvases = page.locator('.volume-panel canvas');
    const first = (await canvases.first().boundingBox())!;
    const second = (await canvases.last().boundingBox())!;
    expect(first.width).toBe(second.width);
    expect(first.height).toBe(second.height);
    if (size.width > size.height) {
      expect(first.y).toBe(second.y);
      expect(second.x).toBeGreaterThan(first.x);
    } else {
      expect(first.x).toBe(second.x);
      expect(second.y).toBeGreaterThan(first.y);
    }
    const slider = page.getByRole('slider', { name: '映射进度' });
    expect((await slider.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.getByRole('button', { name: '俯视', exact: true }).tap();
    await expect(canvases.first()).toHaveAttribute(
      'data-camera',
      /^0\.000,1\.571,/,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(size.width);
  }
});
