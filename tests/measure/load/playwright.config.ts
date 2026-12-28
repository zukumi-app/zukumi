import { chromium, defineConfig } from '@playwright/test';
import { browserPath } from '../../e2e/browsers.ts';
import { address } from './stack.ts';

/**
 * Loading time of a board, not part of any gate. Needs Docker and a machine that has nothing else to
 * do. In this package: playwright test --config load/playwright.config.ts
 *
 * The time between pictures only means something with HEADED=1 on a visible screen.
 */
export default defineConfig({
  testDir: import.meta.dirname,
  testMatch: '*.measure.ts',
  outputDir: `${import.meta.dirname}/../dist/load`,
  globalSetup: './stack.ts',
  workers: 1,
  timeout: 900_000,
  reporter: 'list',
  use: {
    baseURL: address,
    browserName: 'chromium',
    headless: process.env['HEADED'] !== '1',
    locale: 'en-GB',
    viewport: { width: 1920, height: 1080 },
    launchOptions: { executablePath: browserPath(chromium, process.env['CHROMIUM_PATH']) },
  },
});
