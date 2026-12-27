import { defineConfig } from 'vitest/config';

// Measurements, not part of any gate. They need Docker, the image of the local stack and a machine
// that has nothing else to do.
export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ['*.measure.ts'],
    globalSetup: './stack.ts',
    testTimeout: 300_000,
    fileParallelism: false,
  },
});
