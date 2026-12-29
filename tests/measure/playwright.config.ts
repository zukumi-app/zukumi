import { defineConfig, type Project } from '@playwright/test';

/** Only Chromium can simulate an input method. */
const COMPOSITION = '**/composition.spec.ts';
/** What the engine does is the same at every pixel ratio, only where texts lie is not. */
const BEHAVIOUR =
  '**/engine/{board,access,badges,changing,connectors,gliding,people,frames,stacks,graphics-lost,pace}.spec.ts';
const window = { width: 1300, height: 2600 };
const size = `--window-size=${String(window.width)},${String(window.height)}`;

/**
 * Real pixel ratios where the browser offers a switch. The emulated ones leave the layout in CSS
 * pixels, unlike a screen that is set to 125 %.
 */
const agreement = [1, 1.25, 2].flatMap((ratio): Project[] => [
  {
    name: `chromium-${String(ratio)}`,
    testIgnore: BEHAVIOUR,
    use: {
      browserName: 'chromium',
      viewport: null,
      launchOptions: { args: [`--force-device-scale-factor=${String(ratio)}`, size] },
    },
  },
  {
    name: `firefox-${String(ratio)}`,
    testIgnore: [COMPOSITION, BEHAVIOUR],
    use: {
      browserName: 'firefox',
      viewport: window,
      // Without it the page is told a ratio of 1, whatever the browser is set to.
      deviceScaleFactor: ratio,
      launchOptions: { firefoxUserPrefs: { 'layout.css.devPixelsPerPx': String(ratio) } },
    },
  },
  {
    name: `webkit-${String(ratio)}`,
    testIgnore: [COMPOSITION, BEHAVIOUR],
    use: { browserName: 'webkit', viewport: window, deviceScaleFactor: ratio },
  },
]);

const behaviour = (['chromium', 'firefox', 'webkit'] as const).map((browserName): Project => ({
  name: browserName,
  testMatch: BEHAVIOUR,
  use: { browserName, viewport: { width: 1200, height: 760 } },
}));

export default defineConfig({
  testDir: import.meta.dirname,
  outputDir: `${import.meta.dirname}/dist/results`,
  // Deliberately without browser or system: all of them must break lines the same way.
  snapshotPathTemplate: '{testDir}/{testFileDir}/{arg}{ext}',
  fullyParallel: true,
  reporter: [['list'], ['json', { outputFile: `${import.meta.dirname}/dist/report.json` }]],
  use: { baseURL: 'http://127.0.0.1:7449' },
  projects: [...agreement, ...behaviour],
  webServer: {
    command: 'vite build && vite preview',
    cwd: import.meta.dirname,
    url: 'http://127.0.0.1:7449/tests/measure/text/page/',
    reuseExistingServer: false,
  },
});
