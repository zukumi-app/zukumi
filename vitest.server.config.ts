import { defineConfig } from 'vitest/config';

const strict = { lines: 95, functions: 95, branches: 95 };

// Tests of the server, also against a real PostgreSQL and the built server. They need Docker.
export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'source',
          include: ['apps/server/src/**/*.test.ts'],
          setupFiles: `${import.meta.dirname}/vitest.quiet.ts`,
        },
      },
      {
        extends: true,
        test: {
          name: 'services',
          include: [
            'apps/server/test/**/*.test.ts',
            // Every new route and message needs an entry there, so it must not wait for the leak test.
            'apps/server/leak/completeness.test.ts',
          ],
          globalSetup: 'apps/server/test/global-setup.ts',
          testTimeout: 20_000,
          // Hooks start server processes, which takes long on a busy machine.
          hookTimeout: 60_000,
        },
      },
    ],
    // Whoever may do what, and what stays hidden, is held to more.
    coverage: {
      include: ['apps/server/src/**/*.ts'],
      // Entry points run as processes of their own, where nothing is counted.
      exclude: [
        '**/*.test.ts',
        'apps/server/src/{main,migrate,owner,test-mail,keeper,pictures,backup,recovery,watch}.ts',
        'apps/server/src/media/image-process.ts',
      ],
      reporter: [['text', { skipFull: true }]],
      reportsDirectory: 'node_modules/.coverage/server',
      thresholds: {
        lines: 90,
        functions: 90,
        branches: 85,
        'apps/server/src/access/**/*.ts': strict,
        'apps/server/src/rounds/**/*.ts': strict,
      },
    },
  },
});
