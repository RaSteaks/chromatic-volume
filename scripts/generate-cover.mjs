import { webkit } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const origin = process.env.COVER_BASE_URL ?? 'http://127.0.0.1:5173';
const browser = await webkit.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1600, height: 1000 },
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
  });
  await page.goto(new URL('/preview?motion=off&display=srgb', origin).href);
  await page.locator('.preview-page[data-ready="true"]').waitFor();
  const path = fileURLToPath(new URL('../public/cover.png', import.meta.url));
  await page.screenshot({ path });
  console.log(`Generated 1600 × 1000 cover: ${path}`);
  if (process.argv.includes('--gallery')) {
    // Capture the real application, including native controls and readings.
    for (const id of ['pipeline', 'workspace', 'monitor']) {
      await page.goto(new URL('/?fig=' + id + '&display=srgb', origin).href);
      await page.locator('.film-plot canvas[data-painted]').waitFor();
      if (id === 'workspace') {
        await page.getByRole('button', { name: '暖色色块' }).click();
        await page.locator('#film-saturation').fill('1.3');
      }
      if (id === 'monitor') {
        await page.getByRole('button', { name: 'RGB Parade' }).click();
      }
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      await page.screenshot({
        path: fileURLToPath(
          new URL('../docs/images/' + id + '.png', import.meta.url),
        ),
      });
    }
  }
} finally {
  await browser.close();
}
