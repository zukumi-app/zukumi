import { defineConfig } from '@playwright/test';
import measure from '../playwright.config.ts';

/**
 * Compares both ways to the graphics card, what they draw and how long they take. In this package:
 * playwright test --config surfaces/playwright.config.ts --project same-picture
 */
export default defineConfig({
  testDir: import.meta.dirname,
  outputDir: `${import.meta.dirname}/../dist/surfaces`,
  workers: 1,
  timeout: 600_000,
  reporter: 'list',
  use: { ...measure.use, viewport: { width: 1920, height: 1080 } },
  projects: [
    {
      name: 'same-picture',
      testMatch: ['same-picture.compare.ts', 'translation.compare.ts'],
      use: {
        browserName: 'chromium',
        // The processor draws, so this needs no graphics card.
        launchOptions: { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'] },
      },
    },
    // The usual browser, because its reduced variant for tests knows no graphics card. Without one the
    // board refuses WebGPU, so these need a computer that has one.
    {
      name: 'switching',
      testMatch: 'switching.compare.ts',
      use: { browserName: 'chromium', channel: 'chromium' },
    },
    {
      name: 'gain-chromium',
      testMatch: '*.measure.ts',
      use: { browserName: 'chromium', channel: 'chromium' },
    },
    {
      name: 'gain-firefox',
      testMatch: '*.measure.ts',
      // Only Chromium can slow the processor down.
      grepInvert: /slow processor/,
      use: { browserName: 'firefox' },
    },
  ],
  ...(measure.webServer === undefined ? {} : { webServer: measure.webServer }),
});
