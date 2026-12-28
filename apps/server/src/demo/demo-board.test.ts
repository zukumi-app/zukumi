import { languages } from '@zukumi/model';
import { expect, it } from 'vitest';
import { demoPersons } from '../identity/demo-persons.ts';
import { demoBoard } from './demo-board.ts';

const keys = demoPersons.map(({ key }) => key);

it.each(languages)('SPR-01 AK5: with "%s" in the list should find a complete board', (language) => {
  const { columns, steps } = demoBoard(language);

  const authors = columns.flatMap(({ notes }) => notes.map(({ by }) => by));
  expect(steps).not.toHaveLength(0);
  expect(authors).not.toHaveLength(0);
  expect(keys).toEqual(expect.arrayContaining(authors));
});

it('SPR-01 AK5: with a language that has no content should fail and name the file', () => {
  // The type checker would not let it through.
  const read = (): unknown => Reflect.apply(demoBoard, undefined, ['nl']);

  expect(read).toThrow(/nl\/demo-board\.json/);
});
