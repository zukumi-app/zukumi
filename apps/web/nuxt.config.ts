import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { boardChunk } from './build/board-chunk';
import { leanZod } from './build/lean-zod';
import { neededAhead } from './build/needed-ahead';
import { withoutFetch } from './build/without-fetch';
import { withoutLaterTables } from './build/without-later-tables';
import { laterAreas, startAreas } from './i18n/areas';
import { languages, sourceLanguage } from './i18n/languages';
import { pseudoLocale, pseudoLocalize, type MessageTree } from './i18n/pseudo-locale';

const dataDirectory = fileURLToPath(new URL('./.data', import.meta.url));
const tableDirectory = fileURLToPath(new URL('./i18n/locales', import.meta.url));
mkdirSync(`${dataDirectory}/${pseudoLocale}`, { recursive: true });

function tablesOf(language: string, areas: readonly string[]): string[] {
  return areas.map((area) => `${language}/${area}.json`);
}

const look = fileURLToPath(new URL('./app/look', import.meta.url));

const controlLibrary =
  /[\\/]node_modules[\\/](?:reka-ui|@nuxt[\\/]ui|@floating-ui|@vueuse|@tanstack|@internationalized|tailwind-[a-z]+|aria-hidden)[\\/]|%23build%2Fui%2F|[\\/]nuxt-link\.js$|[\\/]ControlIcon\.vue/;
const frameworkLink = /[\\/]nuxt-link\.js$/;

/** No language. The module compiles only tables it knows, so the later ones are listed under it. */
const laterTables = 'later';

const ahead = neededAhead();

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  modules: ['@nuxt/ui', '@nuxtjs/i18n'],
  ssr: false,
  telemetry: false,
  // Neither the app nor what it uses of the library declares components the older way.
  vue: { optionsApi: false },
  devtools: { enabled: false },
  // Leads what a browser has executed back to the source. The delivered build goes without.
  sourcemap: { client: process.env.ZUKUMI_SOURCE_MAPS === undefined ? false : 'hidden' },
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
  typescript: { strict: true },

  // Fonts and icons are part of the build. Nothing is fetched from other servers.
  ui: { fonts: false },
  icon: { provider: 'none', fallbackToApi: false, mode: 'svg' },

  // Stores the scheme only after a person has chosen one.
  colorMode: { storageKey: 'zukumi-scheme', persistOnLoad: false },

  i18n: {
    strategy: 'no_prefix',
    defaultLocale: sourceLanguage,
    locales: languages.map(({ code, name }) => ({
      code,
      name,
      files: tablesOf(code, startAreas),
    })),
    // Tables are compiled during the build.
    // Texts only come from the function for them, so its components and directives stay out as well.
    bundle: { dropMessageCompiler: true, fullInstall: false },
    detectBrowserLanguage: { useCookie: true, cookieKey: 'zukumi-language' },
  },

  vite: {
    // Keeps unused code of zod away from browsers. The server has a build of its own.
    plugins: [leanZod(), withoutFetch(), withoutLaterTables(laterTables), ahead.plugin],
    $client: {
      build: {
        modulePreload: { resolveDependencies: ahead.resolveDependencies },
        rolldownOptions: {
          treeshake: { moduleSideEffects: [{ test: frameworkLink, sideEffects: false }] },
          output: {
            codeSplitting: {
              includeDependenciesRecursively: false,
              groups: [
                // As Nuxt does it without groups of its own, except for its link. Pages use the one of the
                // router, only a few controls of the library that load later need the other.
                { name: 'entry', tags: ['$initial'], test: (id) => !frameworkLink.test(id) },
                { name: boardChunk(), debugName: 'board' },
                // The library for controls falls into dozens of files that wait for each other. Together
                // they come with the first part that needs one.
                { name: 'controls', test: controlLibrary },
              ],
            },
          },
        },
      },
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
        { find: /^\.\.\/locale\/en(?:\.js)?$/, replacement: `${look}/no-control-texts.ts` },
      ],
    },
  },

  nitro: { compressPublicAssets: { brotli: true, gzip: true } },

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
    // Built like any other table, but loaded only when a test selects it.
    'i18n:registerModule': (register) => {
      for (const area of [...startAreas, ...laterAreas]) {
        const source = readFileSync(`${tableDirectory}/${sourceLanguage}/${area}.json`, 'utf8');
        writeFileSync(
          `${dataDirectory}/${pseudoLocale}/${area}.json`,
          JSON.stringify(pseudoLocalize(JSON.parse(source) as MessageTree)),
        );
      }
      register({
        langDir: dataDirectory,
        locales: [
          { code: pseudoLocale, files: tablesOf(pseudoLocale, startAreas) },
          { code: laterTables, files: tablesOf(pseudoLocale, laterAreas) },
        ],
      });
      register({
        langDir: tableDirectory,
        locales: [
          { code: laterTables, files: languages.flatMap(({ code }) => tablesOf(code, laterAreas)) },
        ],
      });
    },
  },
});
