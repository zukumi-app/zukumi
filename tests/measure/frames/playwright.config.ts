import { defineConfig } from '@playwright/test';
import measure from '../playwright.config.ts';

/**
 * Time per frame on the boards of the quality requirements, not part of any gate. Needs a machine that
 * has nothing else to do. In this package: playwright test --config frames/playwright.config.ts
 *
 * Browsers without a window draw as fast as they can, so the time between pictures only means
 * something with HEADED=1 on a visible screen.
 */
const isHeaded = process.env['HEADED'] === '1';

export default defineConfig({
  testDir: import.meta.dirname,
  testMatch: '*.measure.ts',
  outputDir: `${import.meta.dirname}/../dist/frames`,
  workers: 1,
  timeout: 900_000,
  reporter: 'list',
  use: { ...measure.use, headless: !isHeaded, viewport: { width: 1920, height: 1080 } },
  projects: [
    // The usual browser, not its reduced variant for tests.
    { name: 'chromium', use: { browserName: 'chromium', channel: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  ...(measure.webServer === undefined ? {} : { webServer: measure.webServer }),
});
