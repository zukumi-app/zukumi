import { expect, it } from 'vitest';
import { boardObject } from '../board/test-support';
import { countForeignNotes, foreignNotesToConfirm } from './foreign-notes';

const note = (author: string | null) => boardObject('note', { author });

it('ZFL-09 AK4: with notes of others and of unknown people should count both, but not the own ones', () => {
  expect(countForeignNotes([note('jonas'), note(null), note('mira')], 'mira')).toBe(2);
});

it('ZFL-09 AK4: with nobody signed in should count anonymous notes as foreign', () => {
  expect(countForeignNotes([note(null)], null)).toBe(1);
});

it.each([
  [20, null],
  [21, 21],
])('ZFL-09 AK4: with %i notes of others should ask about %s of them', (count, asked) => {
  const theirs = Array.from({ length: count }, () => note('jonas'));

  expect(foreignNotesToConfirm([...theirs, note('mira')], 'mira')).toBe(asked);
});

it('ZFL-09 AK4: with other objects should leave them out', () => {
  expect(countForeignNotes([boardObject('shape'), boardObject('frame')], 'mira')).toBe(0);
});
