import { expect, it } from 'vitest';
import {
  areaOf,
  areaWithin,
  combine,
  findBarelyRun,
  findBelowLimits,
  findUnproven,
  findWrongEntries,
  findWrongNames,
  type BrowserFile,
} from './check-coverage.ts';
import { pageWiring } from './page-wiring.ts';

const field: BrowserFile = {
  path: 'field.ts',
  suite: 'app',
  needs: 'the focus',
  specs: ['writing.spec.ts'],
};
const withDocument = () => 'document.activeElement';
const counts = (total: number, covered: number) => ({ total, covered });

it('Q-40: with a file that needs no browser should ask for unit tests', () => {
  const findings = findWrongEntries(
    [field],
    () => 'export const sum = 1 + 1;',
    () => true,
  );

  expect(findings).toEqual(['field.ts needs no browser, write unit tests for it']);
});

it.each(['// Moves away from the document.', '/**\n * Reads the document.\n */'])(
  'Q-40: with a browser only named in the comment %j should ask for unit tests',
  (comment) => {
    const findings = findWrongEntries(
      [field],
      () => `${comment}\nexport const sum = 1 + 1;`,
      () => true,
    );

    expect(findings).toEqual(['field.ts needs no browser, write unit tests for it']);
  },
);

it('Q-40: with a browser test that is gone should name it', () => {
  const findings = findWrongEntries([field], withDocument, () => false);

  expect(findings).toEqual(['field.ts: writing.spec.ts does not exist']);
});

it('Q-40: with a file that is gone should say so', () => {
  expect(
    findWrongEntries(
      [field],
      () => undefined,
      () => true,
    ),
  ).toEqual(['field.ts does not exist']);
});

it('Q-40: with a file without a browser test should not accept it', () => {
  const findings = findWrongEntries([{ ...field, specs: [] }], withDocument, () => true);

  expect(findings).toEqual(['field.ts names no browser test']);
});

it('Q-40: with a browser test that did not run should call the file not checked', () => {
  const findings = findUnproven([field], () => false, new Set(['field.ts']));

  expect(findings).toEqual(['field.ts: not checked, writing.spec.ts did not run']);
});

it('Q-40: with a test of the same name in the other suite should not take it for its own', () => {
  const engine: BrowserFile = { ...field, suite: 'measure', specs: ['engine/writing.spec.ts'] };

  const findings = findUnproven([engine], (suite) => suite === 'app', new Set(['field.ts']));

  expect(findings).toEqual(['field.ts: not checked, engine/writing.spec.ts did not run']);
});

it('Q-40: with tests that never reached the file should call it not checked', () => {
  const findings = findUnproven([field], () => true, new Set());

  expect(findings).toEqual(['field.ts: not checked, no test has reached it']);
});

it('Q-40: with a file on the list should count what the browser has shown instead of the unit tests', () => {
  const unit = { 'field.ts': { from: 'unit' }, 'sum.ts': { from: 'unit' } };

  const all = combine(unit, { 'field.ts': { from: 'browser' } }, new Set(['field.ts']));

  expect(all).toEqual({ 'field.ts': { from: 'browser' }, 'sum.ts': { from: 'unit' } });
});

it('Q-40: with a file on the list and no browser run should leave it out', () => {
  const all = combine({ 'field.ts': { from: 'unit' } }, {}, new Set(['field.ts']));

  expect(all).toEqual({});
});

it('Q-40: with too few branches should name share and limit', () => {
  const findings = findBelowLimits('apps/web', {
    lines: counts(100, 90),
    functions: counts(10, 9),
    branches: counts(1000, 849),
  });

  expect(findings).toEqual(['apps/web, branches: 84.9 % of 85 %']);
});

it('Q-40: with files of a package and an app should judge each of them on its own', () => {
  const areas = ['packages/engine/src/board/board.ts', 'apps/web/app/keyboard/areas.ts'].map(
    areaOf,
  );

  expect(areas).toEqual(['packages/engine', 'apps/web']);
});

it('Q-40: with a file of the wiring should judge it apart, and a new one beside it as usual', () => {
  const wiring = new Set(pageWiring.map(({ path }) => path));

  const areas = ['keys', 'just-added'].map((name) =>
    areaWithin(`apps/web/app/board/view/${name}.ts`, wiring),
  );

  expect(areas).toEqual(['apps/web, wiring of the board', 'apps/web']);
});

it('Q-40: with a file of the wiring that needs no browser should accept it, but not without its test', () => {
  const [first] = pageWiring;
  if (first === undefined) throw new Error('There is no wiring');
  const source = () => 'export const sum = 1 + 1;';

  const findings = [true, false].map((exists) => findWrongNames([first], source, () => exists));

  expect(findings).toEqual([[], [`${first.path}: ${String(first.specs[0])} does not exist`]]);
});

it('Q-40: with a single file of the wiring hardly run should name it, however good the others are', () => {
  const lines: Readonly<Record<string, ReturnType<typeof counts>>> = {
    'keys.ts': counts(100, 69),
    'core.ts': counts(100, 70),
  };

  const findings = findBarelyRun([{ path: 'keys.ts' }, { path: 'core.ts' }], (path) => {
    const own = lines[path];
    return own === undefined ? undefined : { lines: own };
  });

  expect(findings).toEqual(['keys.ts, lines: 69.0 % of 70 %']);
});

it('Q-40: with no browser run should call every file of the wiring not checked', () => {
  const findings = findUnproven(pageWiring, () => false, new Set());

  expect(findings).toHaveLength(pageWiring.length);
});
