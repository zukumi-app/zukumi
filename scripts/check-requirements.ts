import { globSync, readFileSync } from 'node:fs';
import { report } from './report.ts';

/** Every criterion that is tested by machine. What they say in full is not part of this repository. */
const list = 'tests/requirements.json';
const criterion = /\b([A-Z]{3}-\d{2}) (AK\d+(?:, AK\d+)*)/g;

export function parseRequirements(json: string): string[] {
  const names: unknown = JSON.parse(json);
  const isName = (name: unknown): name is string =>
    typeof name === 'string' && /^[A-Z]{3}-\d{2} AK\d+$/.test(name);
  if (!Array.isArray(names) || !names.every(isName)) {
    throw new Error(`${list} may only contain names such as "NOT-01 AK1"`);
  }
  return names;
}

/** Finds criteria in the title of a test, such as "NOT-01 AK1, AK3: with a should b". */
export function criteriaIn(text: string): string[] {
  return [...text.matchAll(criterion)].flatMap(([, requirement = '', numbers = '']) =>
    numbers.split(', ').map((number) => `${requirement} ${number}`),
  );
}

export function findUntested(
  required: readonly string[],
  testSources: readonly string[],
): string[] {
  const tested = new Set(testSources.flatMap(criteriaIn));
  return required.filter((name) => !tested.has(name)).map((name) => `${name} has no test`);
}

/** One line for the daily gate. A new criterion may wait for its test until the next release. */
export function summarize(untested: readonly string[]): string {
  return `Requirements: ${String(untested.length)} without a test, "pnpm check:requirements" names them\n`;
}

if (import.meta.main) {
  const tests = globSync([
    '{packages,apps}/*/{src,test,generator,app,i18n}/**/*.test.ts',
    'scripts/*.test.ts',
    'tests/*/**/*.spec.ts',
  ]).filter(
    (path) => !path.includes('node_modules') && !path.endsWith('check-requirements.test.ts'),
  );
  const untested = findUntested(
    parseRequirements(readFileSync(list, 'utf8')),
    tests.map((path) => readFileSync(path, 'utf8')),
  );
  if (process.argv.includes('--strict')) report('Requirements', untested);
  else process.stdout.write(summarize(untested));
}
