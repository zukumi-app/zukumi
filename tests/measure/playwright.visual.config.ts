import { defineConfig } from '@playwright/test';
import config from './playwright.config.ts';

/** Takes pictures of every kind of object for people to look at. One browser is enough. */
export default defineConfig({
  ...config,
  testMatch: '**/*.visual.ts',
  snapshotPathTemplate: '../visual/reference/{arg}{ext}',
  // Only people decide what becomes a reference.
  updateSnapshots: 'none',
  expect: { toMatchSnapshot: { maxDiffPixelRatio: 0.002 } },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', viewport: { width: 1300, height: 3800 } } },
  ],
});
