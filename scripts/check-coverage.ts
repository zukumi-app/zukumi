import { existsSync, readFileSync } from 'node:fs';
import { basename, relative, resolve } from 'node:path';
import { keysOf } from '../packages/model/src/typed-object.ts';
import { browserFiles, suites, type BrowserFile, type Suite } from './browser-files.ts';
import { readTests, reportSources } from './browser-coverage.ts';
import { createCoverageMap, type Reports, type Summary } from './coverage-tools.ts';
import { isRecord, parseJson, recordOf } from './json.ts';
import { pageWiring } from './page-wiring.ts';
import { report } from './report.ts';

export type { BrowserFile };

// Limits for each package and app. Vitest checks the stricter ones.
const limits = { lines: 90, functions: 90, branches: 85 } as const;
/** Percent of the lines in each single file of the wiring, so that no other can hide it. */
const LEAST_IN_FILE = 70;
const WIRING = 'apps/web, wiring of the board';

const browserOnly =
  /\b(document|HTMLElement|Element|EditorView|ResizeObserver|MutationObserver|openDB|indexedDB|HTMLCanvasElement|WebGL2RenderingContext|WebGLTexture)\b|#version 300 es/;

type SourceOf = (path: string) => string | undefined;
type HasSpec = (path: string) => boolean;

/** Lists entries that do not belong on the list, so that nobody hides missing unit tests there. */
export function findWrongEntries(
  files: readonly BrowserFile[],
  sourceOf: SourceOf,
  hasSpec: HasSpec,
): string[] {
  return files.flatMap((file) => {
    // A comment may mention what the code does not use.
    const code = sourceOf(file.path)?.replaceAll(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    return [
      ...(code === undefined || browserOnly.test(code)
        ? []
        : [`${file.path} needs no browser, write unit tests for it`]),
      ...findWrongNames([file], sourceOf, hasSpec),
    ];
  });
}

/** Lists entries whose file or test does not exist. */
export function findWrongNames(
  files: readonly BrowserFile[],
  sourceOf: SourceOf,
  hasSpec: HasSpec,
): string[] {
  return files.flatMap(({ path, suite, specs }) => {
    if (sourceOf(path) === undefined) return [`${path} does not exist`];
    const missing = specs.filter((spec) => !hasSpec(`${suites[suite].tests}/${spec}`));
    return [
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
  return keysOf(limits).flatMap((measure) => {
    const { total, covered } = summary[measure];
    const percent = total === 0 ? 100 : (covered / total) * 100;
    return percent >= limits[measure]
      ? []
      : [`${area}, ${measure}: ${percent.toFixed(1)} % of ${String(limits[measure])} %`];
  });
}

/** Files of the wiring that the browser tests reach, but hardly run. */
export function findBarelyRun(
  files: readonly Pick<BrowserFile, 'path'>[],
  summaryOf: (path: string) => Pick<Summary, 'lines'> | undefined,
): string[] {
  return files.flatMap(({ path }) => {
    const { total, covered } = summaryOf(path)?.lines ?? { total: 0, covered: 0 };
    const percent = total === 0 ? 100 : (covered / total) * 100;
    return percent >= LEAST_IN_FILE
      ? []
      : [`${path}, lines: ${percent.toFixed(1)} % of ${String(LEAST_IN_FILE)} %`];
  });
}

/** The wiring is judged on its own, only the files that are named as part of it. */
export function areaWithin(path: string, wiring: ReadonlySet<string>): string {
  return wiring.has(path) ? WIRING : areaOf(path);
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

const listedFiles = [...browserFiles, ...pageWiring];

interface SuiteResult {
  readonly specs: ReadonlySet<string>;
  readonly reports: Reports;
}

/** What the browser tests of a suite have run, nothing if they have not. */
async function readSuite(root: string, counts: string, suite: Suite): Promise<SuiteResult> {
  const { counts: folder, build, origin } = suites[suite];
  const directory = resolve(counts, folder);
  const tests = existsSync(directory) ? readTests(directory) : [];
  const wanted = listedFiles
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
  const counts = process.env['ZUKUMI_COVERAGE'];
  const isStrict = process.argv.includes('--strict');
  const unitFile = `${root}/node_modules/.coverage/unit/coverage-final.json`;
  const unit = parseJson(readFileSync(unitFile, 'utf8'), recordOf(isRecord), unitFile);
  const sourceOf: SourceOf = (path) =>
    existsSync(`${root}/${path}`) ? readFileSync(`${root}/${path}`, 'utf8') : undefined;
  const hasSpec: HasSpec = (path) => existsSync(`${root}/${path}`);
  const wrong = [
    ...findWrongEntries(browserFiles, sourceOf, hasSpec),
    ...findWrongNames(pageWiring, sourceOf, hasSpec),
  ];

  // The quick check runs no browser, so it judges the rest. The gate of a milestone wants all.
  const nothing: SuiteResult = { specs: new Set(), reports: {} };
  const canRead = isStrict && counts !== undefined;
  const results: Readonly<Record<Suite, SuiteResult>> = {
    app: canRead ? await readSuite(root, counts, 'app') : nothing,
    module: canRead ? await readSuite(root, counts, 'module') : nothing,
    measure: canRead ? await readSuite(root, counts, 'measure') : nothing,
  };
  const browser: Reports = Object.fromEntries(
    Object.values(results).flatMap(({ reports }) => Object.entries(reports)),
  );
  const unproven = findUnproven(
    listedFiles,
    (suite, spec) => results[suite].specs.has(spec),
    new Set(Object.keys(browser).map((path) => relative(root, path))),
  );
  if (!isStrict) for (const finding of unproven) process.stdout.write(`  ${finding}\n`);
  const listed = new Set(listedFiles.map(({ path }) => `${root}/${path}`));
  const wiring = new Set(pageWiring.map(({ path }) => path));
  const areas = Map.groupBy(Object.entries(combine(unit, browser, listed)), ([path]) =>
    areaWithin(relative(root, path), wiring),
  );
  const summaryOf = (path: string): Summary | undefined => {
    const file = browser[`${root}/${path}`];
    return file === undefined
      ? undefined
      : createCoverageMap({ [path]: file }).getCoverageSummary();
  };
  report('Coverage', [
    ...wrong,
    ...(isStrict ? unproven : []),
    ...findBarelyRun(pageWiring, summaryOf),
    ...[...areas].flatMap(([area, files]) =>
      findBelowLimits(area, createCoverageMap(Object.fromEntries(files)).getCoverageSummary()),
    ),
  ]);
}
