import type { BoardSummary } from '@zukumi/model';
import { expect, it } from 'vitest';
import { chooseBoards, readChoice } from './choice';

function board(id: string, more: Partial<BoardSummary> = {}): BoardSummary {
  return {
    id,
    name: id,
    place: { type: 'personal', owner: { id: 'mira', name: 'Mira', color: 'ocean', label: null } },
    right: 'full',
    isVisit: false,
    exportRight: 'view',
    isFavorite: false,
    isUntouched: false,
    visitedAt: null,
    present: [],
    ...more,
  };
}

const jonas = { id: 'jonas', name: 'Jonas', color: 'copper', label: null } as const;
const boards = [
  board('a', { visitedAt: '2026-12-20T10:00:00.000Z', isFavorite: true }),
  board('b'),
  board('c', {
    visitedAt: '2026-12-22T10:00:00.000Z',
    place: { type: 'personal', owner: jonas },
    right: 'edit',
  }),
];
const ids = (list: readonly BoardSummary[]) => list.map(({ id }) => id);

it.each([
  ['all', ['a', 'b', 'c']],
  ['favorites', ['a']],
  ['own', ['a', 'b']],
  ['shared', ['c']],
] as const)('BRD-01: with the filter "%s" should show the right boards', (show, expected) => {
  expect(ids(chooseBoards(boards, { show, sort: 'name' }, 'mira'))).toEqual(expected);
});

it('BRD-01: with the last visit as order should end with boards that were never opened', () => {
  expect(ids(chooseBoards(boards, { show: 'all', sort: 'visited' }, 'mira'))).toEqual([
    'c',
    'a',
    'b',
  ]);
});

it('BRD-01: with a choice in the address should use it', () => {
  expect(readChoice({ show: 'own', sort: 'visited' })).toEqual({ show: 'own', sort: 'visited' });
});

it('BRD-01: with unknown values in the address should show everything by name', () => {
  expect(readChoice({ show: ['own', 'all'], sort: 'size' })).toEqual({ show: 'all', sort: 'name' });
});
