import { expect, it } from 'vitest';
import { boardReactionsSchema, noteReactionSchema } from './reaction.ts';
import { testId } from './test-support/factories.ts';

it.each([
  ['one of the offered ones', { emoji: 'heart' }, true],
  ['another one', { emoji: 'poop' }, false],
  ['several at once', { emoji: 'heart', second: 'laugh' }, false],
])('NOT-08 AK2: with %s should answer whether it is a reaction', (_case, body, expected) => {
  expect(noteReactionSchema.safeParse(body).success).toBe(expected);
});

it('NOT-08 AK2: with counts for some reactions only should accept the answer', () => {
  const answer = { notes: [{ object: testId(1), counts: { heart: 2 }, own: null }] };

  expect(boardReactionsSchema.parse(answer)).toEqual(answer);
});
