import { chromium, defineConfig, firefox, webkit } from '@playwright/test';
import { browserPath } from './browsers.ts';
import { address } from './stack.ts';

/** Only Chromium lets a test act as an input method. Pictures of one browser are enough. */
const onlyInChromium = ['**/composition.spec.ts', '**/language-pictures.spec.ts'];

export default defineConfig({
  globalSetup: './global-setup.ts',
  outputDir: '../../test-results',
  forbidOnly: true,
  fullyParallel: true,
  reporter: 'list',
  snapshotPathTemplate: '../visual/reference/{arg}{ext}',
  // Only people decide what becomes a reference.
  updateSnapshots: 'none',
  expect: {
    toHaveScreenshot: { maxDiffPixelRatio: 0.002 },
    toMatchSnapshot: { maxDiffPixelRatio: 0.002 },
  },
  use: {
    baseURL: address,
    locale: 'en-GB',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testDir: 'specs',
      // In Chrome the window ends the full screen, not the page. Keys of a test never reach the window,
      // so somebody has to try this one by hand.
      testIgnore: '**/full-screen.spec.ts',
      use: {
        browserName: 'chromium',
        launchOptions: { executablePath: browserPath(chromium, process.env['CHROMIUM_PATH']) },
      },
    },
    {
      name: 'webkit',
      testDir: 'specs',
      testIgnore: onlyInChromium,
      use: {
        browserName: 'webkit',
        launchOptions: { executablePath: browserPath(webkit, process.env['WEBKIT_PATH']) },
      },
    },
    {
      name: 'firefox',
      testDir: 'specs',
      testIgnore: onlyInChromium,
      use: {
        browserName: 'firefox',
        launchOptions: {
          executablePath: browserPath(firefox, process.env['FIREFOX_PATH']),
          // The note of the browser about the full screen slides over the bar of the board, also each
          // time another window has been closed. A click at that moment never reaches the page.
          firefoxUserPrefs: { 'full-screen-api.warning.timeout': 0 },
        },
      },
    },
  ],
});
