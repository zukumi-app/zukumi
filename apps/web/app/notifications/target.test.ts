import { expect, it } from 'vitest';
import { targetOf } from './target';

const board = { id: 'board', name: 'Tool wall' };

it.each([
  ['a comment', { thread: 'thread', comment: 'comment', object: 'note' }, '#comment=thread'],
  ['an object', { object: 'note' }, '#object=note'],
  ['nothing but the board', {}, ''],
])('ZUS-08 AK2: with %s should lead there', (_case, target, hash) => {
  expect(targetOf({ kind: 'mention', board, target })).toBe(`/boards/board${hash}`);
});

it('ZUG-13 AK2: with a request nobody can answer should lead to the team that needs an owner', () => {
  const request = {
    kind: 'access_requested',
    board,
    target: {},
    teamWithoutOwner: 'team',
  } as const;

  expect(targetOf(request)).toBe('/teams/team');
});

it('ZUS-11 AK4: with something reported should lead to the reports of the board', () => {
  expect(targetOf({ kind: 'reported', board, target: {} })).toBe('/boards/board#reports');
});
