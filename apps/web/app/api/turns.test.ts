import { beforeEach, expect, it, vi } from 'vitest';
import { createTurns, type Turns } from './turns';

const me = vi.hoisted((): { value: { person: { id: string } } | null } => ({ value: null }));
vi.mock('../session/session', () => ({ currentMe: me }));

let turns: Turns;

beforeEach(() => {
  me.value = { person: { id: 'mira' } };
  turns = createTurns();
});

it('with work for the same thing should wait for the earlier one, also if that fails', async () => {
  const first = Promise.withResolvers<undefined>();
  const later = vi.fn(() => Promise.resolve());
  const failing = turns.take('a', () => first.promise);
  const waiting = turns.take('a', later);
  await turns.take('b', () => Promise.resolve());
  const early = later.mock.calls.length;

  first.reject(new Error('refused'));

  await expect(failing).rejects.toThrow('refused');
  await waiting;
  expect([early, later.mock.calls.length]).toEqual([0, 1]);
});

it.each([
  ['somebody else', { person: { id: 'jonas' } }],
  ['nobody', null],
])('ZUG-03 AK1: with %s signed in by then should not do the work', async (_who, afterwards) => {
  const first = Promise.withResolvers<undefined>();
  const later = vi.fn(() => Promise.resolve());
  void turns.take('a', () => first.promise);
  void turns.take('a', later);
  me.value = afterwards;

  first.resolve(undefined);
  await turns.settled();

  expect(later).not.toHaveBeenCalled();
});
