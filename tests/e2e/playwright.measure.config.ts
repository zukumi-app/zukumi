import { defineConfig } from '@playwright/test';
import config from './playwright.config.ts';

/** Measures times, so it needs a machine that does nothing else. Only Chromium reports its own. */
export default defineConfig({
  ...config,
  workers: 1,
  projects: (config.projects ?? [])
    .filter(({ name }) => name === 'chromium' || name === 'firefox')
    .map((project) => ({
      ...project,
      testDir: 'measure',
      testIgnore: project.name === 'firefox' ? '**/measure/overview.spec.ts' : [],
    })),
});
