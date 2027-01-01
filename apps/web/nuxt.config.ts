import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { boardChunk } from './build/board-chunk';
import { leanShaders } from './build/lean-shaders';
import { leanZod } from './build/lean-zod';
import { licenseNotices } from './build/license-notices';
import { neededAhead } from './build/needed-ahead';
import { cutTexts, freshTexts } from './build/text-files';
import { withoutFetch } from './build/without-fetch';
import { withoutHydration } from './build/without-hydration';
import { withoutOldOptions } from './build/without-old-options';

const dataDirectory = fileURLToPath(new URL('./.data', import.meta.url));
const textDirectory = fileURLToPath(new URL('./i18n/locales', import.meta.url));
/** One file for each area, because a page needs only some of them. */
const tableDirectory = `${dataDirectory}/locales`;
cutTexts(textDirectory, tableDirectory);
/** Files that only the build can write, delivered under their own name. */
const builtFiles = `${dataDirectory}/public`;
mkdirSync(builtFiles, { recursive: true });

const look = fileURLToPath(new URL('./app/look', import.meta.url));

const notices = licenseNotices(
  fileURLToPath(new URL('.', import.meta.url)),
  fileURLToPath(new URL('../../THIRD_PARTY_NOTICES.md', import.meta.url)),
  `${builtFiles}/licenses.txt`,
);

const controlLibrary =
  /[\\/]node_modules[\\/](?:reka-ui|@nuxt[\\/]ui|@floating-ui|@vueuse|@tanstack|@internationalized|tailwind-[a-z]+|aria-hidden)[\\/]|%23build%2Fui%2F|[\\/]nuxt-link\.js$|[\\/]ControlIcon\.vue/;
const frameworkLink = /[\\/]nuxt-link\.js$/;

const ahead = neededAhead();

/** Seen from the folder the framework writes its settings for the type checker to. */
const sameRulesAsEverywhere = {
  extends: '../../../tsconfig.base.json',
  // The package for hyphens has no types of its own.
  include: ['../../../packages/engine/src/text/hyphen.d.ts'],
  vueCompilerOptions: {
    strictTemplates: true,
    // What a component passes on to its first element is checked there.
    fallthroughAttributes: true,
    // HTML leaves these names to the page, so there is no list to check them against.
    dataAttributes: ['data-*'],
  },
};

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  modules: ['@nuxt/ui'],
  ssr: false,
  telemetry: false,
  // Neither the app nor what it uses of the library declares components the older way.
  vue: { optionsApi: false },
  devtools: { enabled: false },
  // Leads what a browser has executed back to the source. The delivered build goes without.
  sourcemap: { client: process.env['ZUKUMI_SOURCE_MAPS'] === undefined ? false : 'hidden' },
  css: ['~/assets/main.css'],
  // Under the names of the library, whose own ones stay for the inside of its other controls.
  components: [{ path: '~/look/controls', pathPrefix: false }],
  app: {
    head: {
      // Zod compiles validators with `eval`, which the content policy forbids. It decides that while it
      // loads, so the setting has to be there before any module.
      script: [{ innerHTML: 'globalThis.__zod_globalConfig={jitless:true}' }],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg', sizes: 'any' },
        { rel: 'icon', type: 'image/png', href: '/favicon-32.png', sizes: '32x32' },
        { rel: 'icon', type: 'image/png', href: '/favicon-16.png', sizes: '16x16' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' },
        { rel: 'manifest', href: '/manifest.json' },
      ],
    },
  },
  typescript: {
    strict: true,
    // Tells the linter that these files are components. The type checker reads them itself.
    shim: true,
    tsConfig: sameRulesAsEverywhere,
    nodeTsConfig: {
      ...sameRulesAsEverywhere,
      include: [...sameRulesAsEverywhere.include, '../i18n/**/*'],
    },
    sharedTsConfig: sameRulesAsEverywhere,
  },

  // Fonts and icons are part of the build. Nothing is fetched from other servers.
  ui: { fonts: false },
  icon: { provider: 'none', fallbackToApi: false, mode: 'svg' },

  // Light until a person chooses, whatever the device prefers. Only a choice is stored.
  colorMode: { preference: 'light', storageKey: 'zukumi-scheme', persistOnLoad: false },

  vite: {
    // Keeps unused code of zod away from browsers. The server has a build of its own.
    plugins: [
      leanZod(),
      leanShaders(),
      withoutFetch(),
      withoutHydration(),
      withoutOldOptions(),
      ahead.plugin,
      freshTexts(textDirectory, tableDirectory),
      notices,
    ],
    $client: {
      build: {
        modulePreload: { resolveDependencies: ahead.resolveDependencies },
        rolldownOptions: {
          // How long a build takes depends on the machine and says nothing about the code.
          checks: { bundlerTimings: false },
          treeshake: { moduleSideEffects: [{ test: frameworkLink, sideEffects: false }] },
          output: {
            codeSplitting: {
              includeDependenciesRecursively: false,
              groups: [
                { name: boardChunk(), debugName: 'board', test: (id) => !controlLibrary.test(id) },
                // The library for controls falls into dozens of files that wait for each other. Together
                // they come with the first part that needs one.
                { name: 'controls', test: controlLibrary },
              ],
            },
          },
        },
      },
    },
    // One file for each worker, because the content policy lets a worker load nothing.
    worker: {
      format: 'es',
      plugins: () => [leanZod()],
      rolldownOptions: { output: { codeSplitting: false } },
    },
    resolve: {
      alias: [
        // The app draws the icons of all controls and its messages itself and has texts of its own, so
        // the parts of the library for that would only cost time to load.
        {
          find: '@nuxt/icon/runtime/components/index.js',
          replacement: `${look}/ControlIcon.vue`,
        },
        { find: /^\.\/Toaster\.vue$/, replacement: `${look}/NoToaster.vue` },
        // Its own way to say from which side controls run needs a package the app does not have.
        {
          find: /^\.\.?\/shared\/useDirection\.js$/,
          replacement: `${look}/control-direction.ts`,
        },
        { find: /^\.\.\/locale\/en(?:\.js)?$/, replacement: `${look}/no-control-texts.ts` },
        {
          find: /^.*[\\/]@unhead[\\/]vue[\\/]dist[\\/]legacy\.mjs$/,
          replacement: `${look}/no-head-extras.ts`,
        },
      ],
    },
  },

  nitro: {
    compressPublicAssets: { brotli: true, gzip: true },
    publicAssets: [{ dir: builtFiles, baseURL: '/', maxAge: 0 }],
  },

  hooks: {
    'app:resolve': (app) => {
      // The app has its own icons, colours and texts, loads pages ahead by itself, and has no parts that a
      // server renders.
      app.plugins = app.plugins.filter(
        ({ src }) =>
          !/@nuxt\/icon|@nuxt\/ui\/.*\/colors|island-link-navigation|prefetch\.client|ui-i18n/.test(
            src,
          ),
      );
    },
    'components:extend': (components) => {
      const unused = components.findIndex(({ filePath }) => filePath.includes('@nuxt/icon'));
      if (unused !== -1) components.splice(unused, 1);
    },
    'build:manifest': (manifest) => {
      // The content policy allows scripts, but Firefox counts loading ahead as something else and
      // refuses it. Links still load the page they lead to.
      for (const file of Object.values(manifest)) file.prefetch = false;
      // The size check needs to know which files a page loads.
      writeFileSync(`${dataDirectory}/manifest.json`, JSON.stringify(manifest));
    },
  },
});
