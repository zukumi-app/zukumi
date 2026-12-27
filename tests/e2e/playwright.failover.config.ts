import { defineConfig } from '@playwright/test';
import config from './playwright.config.ts';

/**
 * Stops servers while people work, so nothing else may use the stack. With `--repeat-each` it
 * measures how long a browser is without a connection.
 */
export default defineConfig({
  ...config,
  workers: 1,
  timeout: 90_000,
  projects: (config.projects ?? [])
    .filter(({ name }) => name === 'chromium')
    .map((project) => ({ ...project, testDir: 'failover' })),
});
