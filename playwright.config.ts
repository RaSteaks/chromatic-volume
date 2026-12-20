import { defineConfig } from '@playwright/test';
const testBuild = process.env.PLAYWRIGHT_TEST_BUILD === '1';
// Keep E2E isolated from other Vite projects and from stale local previews.
// A busy test port should fail startup instead of testing the wrong app.
const port = testBuild ? 14173 : 15173;
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  workers: 2,
  timeout: 30000,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['json', { outputFile: 'artifacts/e2e-results.json' }],
  ],
  use: {
    baseURL,
    // Headless WebKit reports the host screen's gamut; pin the canvases to sRGB
    // so results do not depend on the machine. Display P3 has its own test.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: baseURL,
          localStorage: [{ name: 'display-gamut', value: 'srgb' }],
        },
      ],
    },
    browserName: 'webkit',
    headless: true,
    viewport: { width: 1440, height: 1000 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run ${testBuild ? 'preview' : 'dev'} -- --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 15000,
  },
});
