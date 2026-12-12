import { expect, test, type Locator } from '@playwright/test';

const positions = (nodes: Locator) =>
  nodes.evaluateAll((elements) =>
    elements.map((element) => {
      const { x, y } = element.getBoundingClientRect();
      return [x, y];
    }),
  );

test('manual pointer and keyboard scrubbing takes control of every playable figure', async ({
  page,
}) => {
  for (const id of [
    'blackbody',
    'cmf',
    'rgb-cmf',
    'cie1931',
    'tonemap',
    'transfer',
  ]) {
    await page.goto(`/?fig=${id}`);
    const play = page.locator('.play-button');
    const slider = page.locator('.playback input');
    await play.click();
    const box = (await slider.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.65, box.y + box.height / 2);
    await page.mouse.down();
    const held = await slider.inputValue();
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    await page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    await expect(slider).toHaveValue(held);
    await page.mouse.move(box.x + box.width * 0.85, box.y + box.height / 2, {
      steps: 4,
    });
    await page.mouse.up();
    await expect(slider).not.toHaveValue(held);
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    await slider.press('ArrowLeft');
    await expect(play).toHaveAttribute('aria-pressed', 'false');
  }
});

test('paused playback and manual selection reproduce the same wavelength and table', async ({
  page,
}) => {
  const start = new Date('2026-12-12T01:00:00Z');
  await page.clock.install({ time: start });
  await page.goto('/?fig=cmf');
  const canvas = page.locator('.figure-host canvas');
  await expect(canvas).toHaveAttribute('data-painted', /\d+/);
  await page.clock.pauseAt(new Date(start.getTime() + 60_000));
  const play = page.locator('.play-button');
  const slider = page.locator('#lambda');
  const table = page.locator('.figure-readout');
  await play.press('Enter');
  // After the initial frame, 45 nm/s advances by 0.72 nm in 16 ms.
  await page.clock.runFor(32);
  await play.press('Enter');
  await page.clock.runFor(32);
  await expect(slider).toHaveValue('521');
  await expect(page.locator('output[for="lambda"]')).toHaveText('521 nm');
  await expect(table).toContainText('λ = 521 nm');
  const paused = await table.innerText();
  await slider.fill('530');
  await slider.fill('521');
  expect(await table.innerText()).toBe(paused);
});

test('the exposure label keeps the 0.05 EV step across the S-Log3 limit', async ({
  page,
}) => {
  await page.goto('/?fig=transfer');
  const slider = page.locator('#exposure');
  const label = page.locator('output[for="exposure"]');
  const readout = page.locator('.curve-table strong');
  const sony = page
    .locator('.curve-table > span')
    .filter({ hasText: 'S-Log3' });
  await slider.fill('5.25');
  await expect(label).toHaveText('+5.25');
  await expect(readout).toContainText('+5.25 档');
  await expect(sony).toContainText('码值 1022');
  await slider.press('ArrowRight');
  await expect(label).toHaveText('+5.30');
  await expect(readout).toContainText('+5.30 档');
  await expect(sony).toContainText('公式外推');
});

test('the phone CIE legend and numeric columns stay anchored when wide-gamut primaries extend the axes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?fig=cie1931');
  const plot = page.locator('.figure-host canvas');
  const heads = page.locator('.figure-readout .readout-grid .head');
  // Compare the actual two-line legend outside the plot, where its ink is
  // independent of the gamut triangle and the fitted axes.
  const legend = () =>
    plot.evaluate((canvas: HTMLCanvasElement) => {
      const strip = document.createElement('canvas');
      strip.width = canvas.width;
      strip.height = Math.round((40 * canvas.height) / canvas.clientHeight);
      strip
        .getContext('2d')!
        .drawImage(canvas, 0, strip.height - canvas.height);
      return strip.toDataURL();
    });
  await expect(plot).toHaveAttribute('data-gamut', 'srgb-linear');
  const initial = await legend();
  const initialHeads = await positions(heads);
  await page.locator('#gamut-cycle').fill('8');
  await expect(plot).toHaveAttribute('data-gamut', 'dwg-linear');
  await expect(plot).toHaveAttribute('aria-description', /v′ -0\.8 至/);
  expect((await legend()) === initial).toBe(true);
  expect(await positions(heads)).toEqual(initialHeads);

  await page.goto('/?fig=rgb-cmf');
  const lambda = page.locator('#lambda');
  await lambda.scrollIntoViewIfNeeded();
  await lambda.fill('445');
  const signedHeads = await positions(heads);
  await lambda.fill('700');
  expect(await positions(heads)).toEqual(signedHeads);
});

test('a narrow CIE plot separates its numeric ticks and retains the intermediate gridlines', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/?fig=cie1931');
  const canvas = page.locator('.figure-host canvas');
  const tickBands = () =>
    canvas.evaluate((c: HTMLCanvasElement) => {
      const ctx = c.getContext('2d')!;
      const scale = c.height / c.clientHeight;
      // In this portrait layout the plot ends 88 CSS pixels above the bottom.
      // Count separated groups of painted columns in the text and grid bands.
      function groups(
        bottomOffset: number,
        bandHeight: number,
        minRed: number,
        gap: number,
      ) {
        const band = ctx.getImageData(
          0,
          c.height - Math.round(bottomOffset * scale),
          c.width,
          Math.ceil(bandHeight * scale),
        );
        let count = 0,
          last = -Infinity;
        for (let x = 0; x < band.width; x++) {
          for (let y = 0; y < band.height; y++) {
            if (band.data[4 * (y * band.width + x)] <= minRed) continue;
            if (x - last > gap * scale) count++;
            last = x;
            break;
          }
        }
        return count;
      }
      // Scan the grid between the bottom two y ticks, clear of the "-0.8" label.
      return { labels: groups(82, 13, 65, 6), guides: groups(96, 1, 25, 2) };
    });
  await expect(canvas).toHaveAttribute('data-gamut', 'srgb-linear');
  expect((await tickBands()).labels).toBe(7);
  await page.locator('#gamut-cycle').fill('8');
  await expect(canvas).toHaveAttribute('data-gamut', 'dwg-linear');
  // Labels at 0.0, 0.2, 0.4, 0.6. All seven gridlines and the right border remain.
  expect(await tickBands()).toEqual({ labels: 4, guides: 8 });
});

test('transfer curve keys remain mounted and stationary across Legal code limits', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1496, height: 788 });
  await page.goto('/?fig=transfer');
  await page.getByRole('button', { name: 'Legal range' }).click();
  const cursor = page.locator('#exposure');
  const keys = page.locator('.curve-table > span > i');
  const sony = page
    .locator('.curve-table > span')
    .filter({ hasText: 'S-Log3' });
  await cursor.fill('0');
  const initial = await positions(keys);
  const first = (await keys.first().elementHandle())!;
  await expect(sony).toContainText('原生码值');
  for (const exposure of ['-10', '5.30', '10', '0']) {
    await cursor.fill(exposure);
    expect(await positions(keys)).toEqual(initial);
    expect(await first.evaluate((node) => node.isConnected)).toBe(true);
    if (Number(exposure) > 5.25) {
      await expect(sony).toContainText('公式外推');
      await expect(sony).not.toContainText('原生码值');
    }
  }
});

test('lattice captions keep the tracked colour table in place during a transition', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const id of ['rgc', 'aces', 'agx']) {
    await page.goto(`/?fig=${id}`);
    const status = page.locator('.figure-stage-label');
    const height = () =>
      status.evaluate((node) => node.getBoundingClientRect().height);
    const target = page.locator('.figure-host canvas');
    await expect(target).toHaveAttribute('data-progress', /[12]\.000/);
    const initial = await height();
    await page
      .getByRole('group', { name: '状态' })
      .getByRole('button')
      .first()
      .click();
    await expect(status).toContainText('过渡示意');
    expect(await height()).toBe(initial);
    await expect(target).toHaveAttribute('data-progress', '0.000');
    expect(await height()).toBe(initial);
    await expect(status).not.toContainText('过渡示意');
  }
});

test('Look and stage sliders preserve enabled overlay legend entries', async ({
  page,
}) => {
  await page.goto('/?fig=optimal');
  await page.locator('.advanced > summary').click();
  await page.locator('#target').selectOption('stages');
  const chip = page.locator('.overlay-legend > span').first();
  await expect(chip).toBeVisible();
  const original = (await chip.elementHandle())!;
  await page.locator('#strength').fill('0.25');
  await page.locator('#param-redGreen').fill('0.7');
  expect(await original.evaluate((node) => node.isConnected)).toBe(true);
  await page.locator('#overlay-optimal').uncheck();
  await expect(page.locator('.overlay-legend')).toBeHidden();
});

test('the narrow fixation controls stay in place across the adaptation and observation phases', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/?fig=chromatic-adaptation');
  const action = page.getByRole('button', { name: '开始适应' });
  await action.scrollIntoViewIfNeeded();
  const controls = page.locator('.figure-controls');
  const dimensions = () =>
    controls.evaluate((node) => [node.clientWidth, node.clientHeight]);
  const ready = await dimensions();
  await action.click();
  expect(await dimensions()).toEqual(ready);
  await page.getByRole('button', { name: '提前切到灰场' }).click();
  await expect(page.getByRole('status')).toContainText('灰场观察中');
  expect(await dimensions()).toEqual(ready);
});
