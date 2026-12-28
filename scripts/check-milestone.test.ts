import { expect, it } from 'vitest';
import { describeResults, runSteps, steps, type Result } from './check-milestone.ts';

function resultWith(changes: Partial<Result>): Result {
  return { name: 'check', end: 0, seconds: 1, ...changes };
}

it('with a failed step should still run the following ones', () => {
  const named = ['a', 'b', 'c'].map((name) => ({ name, command: [name] }));

  const results = runSteps(
    named,
    ([name]) => (name === 'a' ? 2 : 0),
    () => 0,
  );

  expect(results.map(({ name, end }) => [name, end])).toEqual([
    ['a', 2],
    ['b', 0],
    ['c', 0],
  ]);
});

it('with a step should measure how long it took', () => {
  const times = [1_000, 63_400];

  const results = runSteps(
    [{ name: 'a', command: [] }],
    () => 0,
    () => times.shift() ?? Number.NaN,
  );

  expect(results).toEqual([{ name: 'a', end: 0, seconds: 62 }]);
});

it('with failures should show every exit code and count what failed', () => {
  const overview = describeResults([
    resultWith({ name: 'check' }),
    resultWith({ name: 'audit', end: 1 }),
    resultWith({ name: 'test:e2e', end: 'SIGTERM' }),
  ]);

  expect(overview).toMatch(/check +ok +exit 0/);
  expect(overview).toMatch(/audit +FAILED +exit 1/);
  expect(overview).toMatch(/test:e2e +FAILED +exit SIGTERM/);
  expect(overview).toContain('2 of 3 steps failed');
});

it('with only passed steps should say so', () => {
  expect(describeResults([resultWith({})])).toContain('All steps passed');
});

it('with a milestone should measure the pace after all other tests', () => {
  const tests = steps.map(({ name }) => name).filter((name) => name.startsWith('test:'));

  expect(tests.at(-1)).toBe('test:pace');
});
