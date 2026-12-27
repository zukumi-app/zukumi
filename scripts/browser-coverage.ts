import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { TestCoverage } from '../tests/e2e/coverage.ts';

/** The report of one source file as Istanbul writes it. Only its libraries look inside. */
export type FileReport = Readonly<Record<string, unknown>>;
export type Reports = Readonly<Record<string, FileReport>>;

interface SourceMap {
  readonly version: number;
  readonly sources: readonly string[];
}

interface ScriptRuns {
  readonly url: string;
  readonly scriptId: string;
  readonly functions: readonly object[];
}

interface CoverageMap {
  merge(reports: Reports): void;
  toJSON(): Reports;
}

// The same tools that measure the unit tests, so that both parts count in the same way.
const requireTool = createRequire(createRequire(import.meta.url).resolve('@vitest/coverage-v8'));
const { mergeScriptCovs } = requireTool('@bcoe/v8-coverage') as {
  mergeScriptCovs: (runs: readonly ScriptRuns[]) => ScriptRuns | undefined;
};
const { parseAstAsync } = requireTool('vitest/node') as {
  parseAstAsync: (code: string) => Promise<object>;
};
const { convert } = requireTool('ast-v8-to-istanbul') as {
  convert: (options: object) => Promise<Reports>;
};
const { createCoverageMap } = requireTool('@vitest/istanbul-lib-coverage') as {
  createCoverageMap: () => CoverageMap;
};

export function readTests(directory: string): TestCoverage[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith('.json.gz'))
    .map(
      (name) =>
        JSON.parse(gunzipSync(readFileSync(`${directory}/${name}`)).toString()) as TestCoverage,
    );
}

/**
 * Leads the counts of delivered scripts back to the wanted source files. The build has to hold
 * exactly the scripts that have run, or the counts would end up at the wrong lines. The maps name
 * the sources as seen from the origin, where the build was made.
 */
export async function reportSources(
  tests: readonly TestCoverage[],
  { build, origin }: { readonly build: string; readonly origin: string },
  wanted: ReadonlySet<string>,
): Promise<Reports> {
  const runs = Map.groupBy(
    tests.flatMap(({ scripts }) => scripts),
    ({ path }) => path,
  );
  const all = createCoverageMap();
  for (const [path, scripts] of runs) {
    const file = `${build}${path}`;
    const code = readFileSync(file, 'utf8');
    const checksum = createHash('sha256').update(code).digest('hex');
    if (scripts.some((script) => script.checksum !== checksum)) {
      throw new Error(`The tests ran another build: ${path} differs`);
    }
    // A script without a map holds nothing but helpers of the build tool.
    if (!existsSync(`${file}.map`)) continue;
    const sourceMap = JSON.parse(readFileSync(`${file}.map`, 'utf8')) as SourceMap;
    const sources = sourceMap.sources.map((source) => resolve(dirname(`${origin}${path}`), source));
    if (!sources.some((source) => wanted.has(source))) continue;
    const coverage = mergeScriptCovs(
      scripts.map(({ functions }) => ({
        url: pathToFileURL(file).href,
        scriptId: path,
        functions: functions.map(({ ranges }) => ({
          functionName: '',
          isBlockCoverage: true,
          ranges,
        })),
      })),
    );
    const reports = await convert({
      code,
      ast: parseAstAsync(code),
      sourceMap: { ...sourceMap, sources },
      coverage,
    });
    all.merge(Object.fromEntries(Object.entries(reports).filter(([source]) => wanted.has(source))));
  }
  return all.toJSON();
}
