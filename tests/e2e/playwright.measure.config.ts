import { defineConfig } from '@playwright/test';
import config from './playwright.config.ts';

/** Measures times, so it needs a machine that does nothing else. Only this browser reports them. */
export default defineConfig({
  ...config,
  workers: 1,
  projects: (config.projects ?? [])
    .filter(({ name }) => name === 'chromium')
    .map((project) => ({ ...project, testDir: 'measure' })),
});
