import { defineConfig } from 'vitest/config';

const web = `${import.meta.dirname}/apps/web`;

export default defineConfig({
  // The short paths Nuxt offers. What it imports by itself, tests of such a module have to supply.
  resolve: { alias: { '~~': web, '~': `${web}/app` } },
  test: {
    include: [
      'packages/*/{src,test,generator}/**/*.test.ts',
      'apps/*/{src,app,i18n,measure}/**/*.test.ts',
      'scripts/**/*.test.ts',
    ],
    unstubEnvs: true,
    // The server has limits of its own, components are tested in browsers.
    // The limits for everything together need what browsers have run, so a check of its own has them.
    coverage: {
      include: ['packages/*/src/**/*.ts', 'apps/web/{app,i18n}/**/*.ts'],
      exclude: ['**/*.test.ts', '**/test-support.ts', '**/generated/**'],
      reporter: [['text', { skipFull: true }], ['json']],
      reportsDirectory: 'node_modules/.coverage/unit',
      thresholds: {
        'packages/model/src/**/*.ts': { lines: 95, functions: 95, branches: 95 },
      },
    },
  },
});
