import type { DrawingJobs } from '../exporting/draw-job';
import { inBackground } from './background';

export const runDrawingJob = inBackground<DrawingJobs>({
  start:
    typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined'
      ? null
      : () => new Worker(new URL('./drawing.worker.ts', import.meta.url), { type: 'module' }),
  here: async () => {
    const { drawingHandlers } = await import('../exporting/draw-job');
    // The page has its fonts already.
    return drawingHandlers({ document, addFonts: async () => Promise.resolve() });
  },
});
