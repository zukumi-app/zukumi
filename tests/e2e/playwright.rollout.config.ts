import { defineConfig } from '@playwright/test';
import failover from './playwright.failover.config.ts';

/** Replaces the running version while a tab is open, so nothing else may use the stack. */
export default defineConfig({
  ...failover,
  timeout: 180_000,
  projects: (failover.projects ?? []).map((project) => ({ ...project, testDir: 'rollout' })),
});
