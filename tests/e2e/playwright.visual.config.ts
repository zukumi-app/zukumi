import { defineConfig } from '@playwright/test';
import config from './playwright.config.ts';

/** Takes pictures of the views for people to look at. One browser is enough. */
export default defineConfig({
  ...config,
  projects: (config.projects ?? [])
    .filter(({ name }) => name === 'chromium')
    .map((project) => ({ ...project, testDir: 'visual' })),
});
