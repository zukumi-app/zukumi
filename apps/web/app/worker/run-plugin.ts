import { inBackground } from './background';
import type { PluginJobs } from './plugin-jobs';

export const runPlugin = inBackground<PluginJobs>({
  start:
    typeof Worker === 'undefined'
      ? null
      : () => new Worker(new URL('./plugins.worker.ts', import.meta.url), { type: 'module' }),
  // Only a worker keeps a plugin away from the page and the network.
  here: () => Promise.reject(new Error('A plugin never runs on the page')),
  givesItems: false,
});
