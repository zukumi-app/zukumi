import { defineConfig } from '@playwright/test';
import config from './playwright.config.ts';

/** Measures the time of every way through the application, so nothing else may run on the machine. */
export default defineConfig({
  ...config,
  // The stack first, because starting it keeps the machine busy.
  globalSetup: ['./global-setup.ts', './pace/quiet.ts'],
  workers: 1,
  timeout: 45 * 60_000,
  projects: (config.projects ?? [])
    .filter(({ name }) => name === 'chromium' || name === 'firefox')
    .map((project) => ({ ...project, testDir: 'pace' })),
});
