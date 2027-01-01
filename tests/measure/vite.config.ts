import { defineConfig } from 'vite';

const root = `${import.meta.dirname}/../..`;

/** Serves the pages for measuring and the playground of the engine. */
export default defineConfig({
  root,
  // The engine has neither a bundler nor the fonts of its own.
  resolve: {
    alias: {
      '@fontsource/source-code-pro': `${root}/apps/web/node_modules/@fontsource/source-code-pro`,
      '@fontsource-variable/figtree': `${import.meta.dirname}/node_modules/@fontsource-variable/figtree`,
    },
  },
  // The pages wait for font and patterns before they offer anything.
  build: {
    target: 'esnext',
    outDir: `${import.meta.dirname}/dist/pages`,
    emptyOutDir: true,
    // Lead what a browser has executed back to the source.
    sourcemap: 'hidden',
    rolldownOptions: {
      input: [
        `${import.meta.dirname}/text/page/index.html`,
        `${import.meta.dirname}/engine/page/index.html`,
        `${import.meta.dirname}/surfaces/page/index.html`,
        `${root}/packages/engine/dev/index.html`,
      ],
    },
  },
  server: { host: '127.0.0.1', port: 7449, strictPort: true },
  preview: { host: '127.0.0.1', port: 7449, strictPort: true },
});
