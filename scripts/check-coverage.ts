import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, relative, resolve } from 'node:path';
import { readTests, reportSources, type Reports } from './browser-coverage.ts';
import { report } from './report.ts';

const suites = {
  app: {
    tests: 'tests/e2e/specs',
    counts: '.',
    build: 'node_modules/.coverage/app',
    origin: 'apps/web/.output/public',
  },
  module: {
    tests: 'tests/e2e/specs',
    counts: 'modules',
    build: 'node_modules/.coverage/modules',
    origin: 'apps/web/dist',
  },
  measure: {
    tests: 'tests/measure',
    counts: 'measure',
    build: 'tests/measure/dist/pages',
    origin: 'tests/measure/dist/pages',
  },
} as const;
type Suite = keyof typeof suites;

export interface BrowserFile {
  readonly path: string;
  /**
   * `app`: the tests of the whole application. `module`: those that load the file without the app.
   * `measure`: those of the engine on its own pages.
   */
  readonly suite: Suite;
  /** What only a browser has. */
  readonly needs: string;
  /** The browser tests that run this file. */
  readonly specs: readonly string[];
}

// These files work on the page itself or on the storage of the browser. Everything else needs unit
// tests. The files still count in full, only their evidence comes from the tests in Chromium.
const browserFiles: readonly BrowserFile[] = [
  {
    suite: 'app',
    path: 'apps/web/app/writing/text-field.ts',
    needs: 'an editable field with its events and input methods',
    specs: ['writing.spec.ts', 'writing-together.spec.ts', 'composition.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/writing/use-writing.ts',
    needs: 'the field over the canvas and the focus',
    specs: ['writing.spec.ts', 'board.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/writing/shared-text-plugin.ts',
    needs: 'the view of the editor',
    specs: ['writing-together.spec.ts'],
  },
  {
    suite: 'module',
    path: 'apps/web/app/connection/browser-queue.ts',
    needs: 'IndexedDB',
    specs: ['browser-queue.spec.ts', 'expiry.spec.ts'],
  },
  {
    suite: 'module',
    path: 'apps/web/app/rounds/browser-hidden-notes.ts',
    needs: 'IndexedDB',
    specs: ['browser-hidden-notes.spec.ts', 'expiry.spec.ts'],
  },
  {
    suite: 'module',
    path: 'apps/web/app/media/browser-pictures.ts',
    needs: 'IndexedDB',
    specs: ['browser-pictures.spec.ts', 'expiry.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/look/roving-focus.ts',
    needs: 'the focus and which buttons are shown',
    specs: ['speaking.spec.ts', 'narrow.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/keyboard/areas.ts',
    needs: 'the focus and the elements around it',
    specs: ['board.spec.ts', 'speaking.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/board/use-obstacles.ts',
    needs: 'the layout of the page',
    specs: ['orientation.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/plugins/focus-clicked-button.ts',
    needs: 'the focus',
    specs: ['focus.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/writing/start-field.ts',
    needs: 'an editable field with the focus and input methods',
    specs: ['first-characters.spec.ts', 'composition.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/look/steady-submenus.ts',
    needs: 'the focus and the menus of the page',
    specs: ['board-menu.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/look/first-item.ts',
    needs: 'the focus in an open menu',
    specs: ['board-menu.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/look/return-focus.ts',
    needs: 'the focus',
    specs: ['outline.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/look/focus-first.ts',
    needs: 'the focus',
    specs: ['inserting.spec.ts', 'loading.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/comments/use-height.ts',
    needs: 'the layout of the page',
    specs: ['comments.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/people/figure-room.ts',
    needs: 'the layout of the page',
    specs: ['people-many.spec.ts', 'narrow.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/api/save-file.ts',
    needs: 'a download',
    specs: ['export.spec.ts', 'board-file.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/media/choose-files.ts',
    needs: 'the file dialog',
    specs: ['pictures.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/media/use-file-drop.ts',
    needs: 'files dragged onto the page',
    specs: ['pictures.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/presentation/use-full-screen.ts',
    needs: 'the full screen',
    specs: ['presentation.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/presentation/board-presentation.ts',
    needs: 'the full screen and the focus',
    specs: ['presentation.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/exporting/print-sheets.ts',
    needs: 'the page to print and its pictures',
    specs: ['export.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/exporting/embedded-fonts.ts',
    needs: 'the fonts of the page',
    specs: ['export.spec.ts'],
  },
  {
    suite: 'app',
    path: 'apps/web/app/exporting/picture-address.ts',
    needs: 'a canvas',
    specs: ['pictures.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/export/canvas-painter.ts',
    needs: 'a canvas',
    specs: ['export-contents.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/export/pdf/browser-tools.ts',
    needs: 'a canvas and the fonts of the page',
    specs: ['export-contents.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/export/index.ts',
    needs: 'a canvas',
    specs: ['export.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/export/to-png.ts',
    needs: 'a canvas that becomes a file',
    specs: ['export.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/board/board.ts',
    needs: 'the canvas with its events and its size',
    specs: ['board.spec.ts', 'people.spec.ts', 'outline.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/render/graphics.ts',
    needs: 'a canvas that can lose its graphics',
    specs: ['engine/graphics.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/render/shaders.ts',
    needs: 'a graphics card that translates them',
    specs: ['engine/graphics.spec.ts', 'engine/shapes.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/render/webgl.ts',
    needs: 'WebGL 2',
    specs: ['engine/graphics.spec.ts', 'engine/shapes.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/text/measure.ts',
    needs: 'the widths of real letters',
    specs: ['text/agreement.spec.ts'],
  },
  {
    suite: 'app',
    path: 'packages/engine/src/render/picture-canvas.ts',
    needs: 'a canvas',
    specs: ['drawn-colours.spec.ts'],
  },
  {
    suite: 'measure',
    path: 'packages/engine/src/board/decorations.ts',
    needs: 'elements over the canvas',
    specs: ['engine/people.spec.ts', 'engine/badges.spec.ts'],
  },
];

// Limits for each package and app. Vitest checks the stricter ones.
const limits = { lines: 90, functions: 90, branches: 85 } as const;
type Measure = keyof typeof limits;
export type Summary = Readonly<
  Record<Measure, { readonly total: number; readonly covered: number }>
>;

const browserOnly =
  /\b(document|HTMLElement|Element|EditorView|ResizeObserver|MutationObserver|openDB|indexedDB|HTMLCanvasElement|WebGL2RenderingContext)\b|#version 300 es/;

/** Lists entries that do not belong on the list, so that nobody hides missing unit tests there. */
export function findWrongEntries(
  files: readonly BrowserFile[],
  sourceOf: (path: string) => string | undefined,
  hasSpec: (path: string) => boolean,
): string[] {
  return files.flatMap(({ path, suite, specs }) => {
    const missing = specs.filter((spec) => !hasSpec(`${suites[suite].tests}/${spec}`));
    const source = sourceOf(path);
    if (source === undefined) return [`${path} does not exist`];
    // A comment may mention what the code does not use.
    const code = source.replaceAll(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    return [
      ...(browserOnly.test(code) ? [] : [`${path} needs no browser, write unit tests for it`]),
      ...(specs.length === 0 ? [`${path} names no browser test`] : []),
      ...missing.map((spec) => `${path}: ${spec} does not exist`),
    ];
  });
}

/** Files without evidence, because one of their tests has not run or none of them reached the file. */
export function findUnproven(
  files: readonly BrowserFile[],
  hasRun: (suite: Suite, spec: string) => boolean,
  reported: ReadonlySet<string>,
): string[] {
  return files.flatMap(({ path, suite, specs }) => {
    const missing = specs.filter((spec) => !hasRun(suite, basename(spec)));
    if (missing.length > 0) return [`${path}: not checked, ${missing.join(', ')} did not run`];
    return reported.has(path) ? [] : [`${path}: not checked, no test has reached it`];
  });
}

export function findBelowLimits(area: string, summary: Summary): string[] {
  return (Object.keys(limits) as Measure[]).flatMap((measure) => {
    const { total, covered } = summary[measure];
    const percent = total === 0 ? 100 : (covered / total) * 100;
    return percent >= limits[measure]
      ? []
      : [`${area}, ${measure}: ${percent.toFixed(1)} % of ${String(limits[measure])} %`];
  });
}

/** One area for each package and app, so that a good one cannot hide another. */
export function areaOf(path: string): string {
  return path.split('/').slice(0, 2).join('/');
}

/** Adds up all files. Those on the list count with what the browser has shown. */
export function combine(unit: Reports, browser: Reports, listed: ReadonlySet<string>): Reports {
  return {
    ...Object.fromEntries(Object.entries(unit).filter(([path]) => !listed.has(path))),
    ...browser,
  };
}

function summarise(reports: Reports): Summary {
  const requireTool = createRequire(createRequire(import.meta.url).resolve('@vitest/coverage-v8'));
  const { createCoverageMap } = requireTool('@vitest/istanbul-lib-coverage') as {
    createCoverageMap: (all: Reports) => { getCoverageSummary: () => Summary };
  };
  return createCoverageMap(reports).getCoverageSummary();
}

interface SuiteResult {
  readonly specs: ReadonlySet<string>;
  readonly reports: Reports;
}

/** What the browser tests of a suite have run, nothing if they have not. */
async function readSuite(root: string, counts: string, suite: Suite): Promise<SuiteResult> {
  const { counts: folder, build, origin } = suites[suite];
  const directory = resolve(counts, folder);
  const tests = existsSync(directory) ? readTests(directory) : [];
  const wanted = browserFiles
    .filter((file) => file.suite === suite)
    .map(({ path }) => `${root}/${path}`);
  return {
    specs: new Set(tests.map(({ spec }) => spec)),
    reports: await reportSources(
      tests,
      { build: `${root}/${build}`, origin: `${root}/${origin}` },
      new Set(wanted),
    ),
  };
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '..');
  const counts = process.env.ZUKUMI_COVERAGE;
  const isStrict = process.argv.includes('--strict');
  const unit = JSON.parse(
    readFileSync(`${root}/node_modules/.coverage/unit/coverage-final.json`, 'utf8'),
  ) as Reports;
  const wrong = findWrongEntries(
    browserFiles,
    (path) => (existsSync(`${root}/${path}`) ? readFileSync(`${root}/${path}`, 'utf8') : undefined),
    (path) => existsSync(`${root}/${path}`),
  );

  // The quick check runs no browser, so it judges the rest. The gate of a milestone wants all.
  const nothing: SuiteResult = { specs: new Set(), reports: {} };
  const canRead = isStrict && counts !== undefined;
  const results: Readonly<Record<Suite, SuiteResult>> = {
    app: canRead ? await readSuite(root, counts, 'app') : nothing,
    module: canRead ? await readSuite(root, counts, 'module') : nothing,
    measure: canRead ? await readSuite(root, counts, 'measure') : nothing,
  };
  const browser = Object.assign(
    {},
    ...Object.values(results).map(({ reports }) => reports),
  ) as Reports;
  const unproven = findUnproven(
    browserFiles,
    (suite, spec) => results[suite].specs.has(spec),
    new Set(Object.keys(browser).map((path) => relative(root, path))),
  );
  if (!isStrict) for (const finding of unproven) process.stdout.write(`  ${finding}\n`);
  const listed = new Set(browserFiles.map(({ path }) => `${root}/${path}`));
  const areas = Map.groupBy(Object.entries(combine(unit, browser, listed)), ([path]) =>
    areaOf(relative(root, path)),
  );
  report('Coverage', [
    ...wrong,
    ...(isStrict ? unproven : []),
    ...[...areas].flatMap(([area, files]) =>
      findBelowLimits(area, summarise(Object.fromEntries(files))),
    ),
  ]);
}
