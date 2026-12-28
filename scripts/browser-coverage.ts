import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import type { TestCoverage } from '../tests/e2e/coverage.ts';
import {
  convert,
  createCoverageMap,
  mergeScriptCovs,
  parseAstAsync,
  type Reports,
} from './coverage-tools.ts';
import { isNumber, isRecord, isText, listOf, parseJson } from './json.ts';

interface SourceMap {
  readonly version: number;
  readonly sources: readonly string[];
}

function isSourceMap(value: unknown): value is SourceMap {
  return isRecord(value) && isNumber(value['version']) && listOf(isText)(value['sources']);
}

/** The tests write these files themselves, so only the outline is looked at. */
function isTestCoverage(value: unknown): value is TestCoverage {
  return isRecord(value) && isText(value['spec']) && listOf(isRecord)(value['scripts']);
}

export function readTests(directory: string): TestCoverage[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith('.json.gz'))
    .map((name) => {
      const json = gunzipSync(readFileSync(`${directory}/${name}`)).toString();
      return parseJson(json, isTestCoverage, name);
    });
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
    const sourceMap = parseJson(readFileSync(`${file}.map`, 'utf8'), isSourceMap, `${file}.map`);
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
