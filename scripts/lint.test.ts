import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import { lintRuns } from './lint.ts';

it('with an area of its own should leave it out of the last run', () => {
  const runs = lintRuns();

  const areas = runs.slice(0, -1).flat();
  const ignored = runs.at(-1)?.filter((part) => part.endsWith('/'));

  expect(runs.at(-1)?.[0]).toBe('.');
  expect(ignored).toEqual(areas.map((area) => `${area}/`));
});

it('with every area should name a folder that exists', () => {
  const areas = lintRuns().slice(0, -1).flat();

  expect(areas.filter((area) => !existsSync(area))).toEqual([]);
});
