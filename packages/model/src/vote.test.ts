import { expect, it } from 'vitest';
import type { BoardObject } from './objects.ts';
import { boardState, noteObject, objectOf, testId } from './test-support/factories.ts';
import { isVotable, voteRulesSchema } from './vote.ts';
import { voteStartSchema } from './vote-choices.ts';

const rules = { question: 'Which first?', perPerson: 3, perObject: 1, guestsMayVote: true };
const frame = testId(0xf);

it.each([
  ['the usual rules', {}, true],
  ['twenty votes for each person', { perPerson: 20, perObject: 20 }, true],
  ['no votes', { perPerson: 0 }, false],
  ['too many votes', { perPerson: 21 }, false],
  ['too many votes for one object', { perObject: 21 }, false],
  ['half a vote', { perPerson: 1.5 }, false],
  ['no question', { question: ' ' }, false],
  ['a question that is too long', { question: 'x'.repeat(141) }, false],
])('WRK-07 AK1: with %s should answer whether the vote is possible', (_case, changes, expected) => {
  expect(voteRulesSchema.safeParse({ ...rules, ...changes }).success).toBe(expected);
});

it.each([
  ['no time', { durationMs: null, endsAt: null }, true],
  ['a duration', { durationMs: 60_000, endsAt: null }, true],
  ['an end', { durationMs: null, endsAt: '2026-12-24T10:00:00.000Z' }, true],
  ['both', { durationMs: 60_000, endsAt: '2026-12-24T10:00:00.000Z' }, false],
])('WRK-07 AK10: with %s should answer whether the vote can start', (_case, time, expected) => {
  expect(voteStartSchema.safeParse({ ...rules, frame: null, ...time }).success).toBe(expected);
});

function noteIn(holder: number, id: number): BoardObject {
  return noteObject(testId(id), { parent: testId(holder) });
}

it.each([
  ['a note in the frame', 1, true],
  ['a note in something else inside the frame', 2, true],
  ['a note outside', 3, false],
  ['a note in another frame', 4, false],
  ['an object that is gone', 5, false],
])('WRK-07 AK7: with %s should answer whether it takes part', (_case, id, expected) => {
  const { objects } = boardState([
    noteIn(0xf, 1),
    noteIn(1, 2),
    noteObject(testId(3)),
    noteIn(9, 4),
  ]);

  expect(isVotable(objects, testId(id), frame)).toBe(expected);
});

it('WRK-07 AK7: with a shape should not take part', () => {
  const shape = objectOf('shape', testId(1));

  expect(isVotable(boardState([shape]).objects, testId(1), null)).toBe(false);
});
