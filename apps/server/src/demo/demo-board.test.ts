import { expect, it } from 'vitest';
import { demoPersons } from '../identity/demo-persons.ts';
import { demoBoard, demoLanguages } from './demo-board.ts';

const keys = demoPersons.map(({ key }) => key);

it.each(demoLanguages)(
  'SPR-01 AK5: with "%s" in the list should find a complete board',
  (language) => {
    const { columns, steps } = demoBoard(language);

    const authors = columns.flatMap(({ notes }) => notes.map(({ by }) => by));
    expect(steps).not.toHaveLength(0);
    expect(authors).not.toHaveLength(0);
    expect(keys).toEqual(expect.arrayContaining(authors));
  },
);

it('SPR-01 AK5: with several languages should have a board of its own for each', () => {
  const names = demoLanguages.map((language) => demoBoard(language).name);

  expect(new Set(names).size).toBe(demoLanguages.length);
});
