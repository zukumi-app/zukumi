import { inBackground } from './background';
import type { FileJobs } from './file-jobs';

export const runFileJob = inBackground<FileJobs>({
  start:
    typeof Worker === 'undefined'
      ? null
      : () => new Worker(new URL('./files.worker.ts', import.meta.url), { type: 'module' }),
  here: async () => (await import('./file-jobs')).fileHandlers,
});
