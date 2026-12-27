import { expect, it } from 'vitest';
import { hasOnlyOwnChanges, joinRun, noteOwnChange, ownUntil } from './writes.ts';
import { noteObject, testId } from './test-support/factories.ts';

const note = testId(1);

/** Own changes as pairs of the number before and the own one. */
function runOf(...changes: [number, number][]): Map<string, number> {
  const writes = new Map<string, number>();
  for (const [previous, seq] of changes) noteOwnChange(writes, note, previous, seq);
  return writes;
}

it.each<[string, [number, number][], number, number | null]>([
  ['no own change', [], 5, 5],
  [
    'own changes one after the other',
    [
      [0, 3],
      [3, 7],
    ],
    0,
    7,
  ],
  [
    'someone else in between',
    [
      [0, 3],
      [5, 7],
    ],
    0,
    null,
  ],
  [
    'someone else before the given number',
    [
      [0, 3],
      [5, 7],
    ],
    5,
    7,
  ],
  ['own changes before the given number', [[0, 3]], 6, 6],
  [
    'an older change noted late',
    [
      [3, 7],
      [0, 2],
    ],
    3,
    7,
  ],
])('with %s should answer up to where they reach', (_, changes, since, expected) => {
  expect(ownUntil(runOf(...changes), note, since)).toBe(expected);
});

it('with a run that continues another one should join both', () => {
  const writes = runOf([0, 3]);

  joinRun(writes, note, runOf([3, 7], [7, 8]));

  expect(ownUntil(writes, note, 0)).toBe(8);
});

it('with a later run after someone else should not join them', () => {
  const writes = runOf([0, 3]);

  joinRun(writes, note, runOf([5, 8]));

  expect(ownUntil(writes, note, 0)).toBeNull();
});

it('with a change of someone else after the own ones should see it', () => {
  const object = noteObject(note, {}, { changedSeqs: { x: 9 } });

  expect(hasOnlyOwnChanges(runOf([1, 7]), object, 1)).toBe(false);
});

it('with a restoration after the own changes should not take it for a change', () => {
  const object = noteObject(note, {}, { changedSeqs: { x: 7, restored: 9 } });

  expect(hasOnlyOwnChanges(runOf([1, 7]), object, 1)).toBe(true);
});
