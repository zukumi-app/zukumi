import { defineConfig } from 'vitest/config';

// Proves that hidden contents leave the server on no way. Needs Docker and the built server.
export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ['*.test.ts'],
    globalSetup: '../test/global-setup.ts',
    testTimeout: 120_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
