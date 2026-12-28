import type { BoardSummary } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { arrangeBoards, type GivenBoards } from './arrange';

function boards(count: number, visited = count): BoardSummary[] {
  return Array.from({ length: count }, (_, index) => ({
    id: String(index),
    name: `Board ${String(count - index)}`,
    place: { type: 'personal', owner: { id: 'mira', name: 'Mira', color: 'ocean', label: null } },
    right: 'full',
    isVisit: false,
    exportRight: 'view',
    isFavorite: false,
    isUntouched: false,
    visitedAt: index < visited ? '2026-12-23T10:00:00Z' : null,
    present: [],
  }));
}

const few = (visited: readonly BoardSummary[]): GivenBoards => ({
  visited,
  favorites: [],
  isLong: false,
  hasLatest: true,
});
const many = (
  visited: readonly BoardSummary[],
  favorites: readonly BoardSummary[] = [],
): GivenBoards => ({ visited, favorites, isLong: true, hasLatest: true });

const ids = (list: readonly BoardSummary[]) => list.map(({ id }) => id);

it('BRD-01 AK1: with visited boards should lead with the last one and keep the order', () => {
  const { latest, others } = arrangeBoards(few(boards(3)));

  expect(latest?.id).toBe('0');
  expect(ids(others)).toEqual(['1', '2']);
});

it('BRD-01 AK1: with boards that were never opened should offer none to continue with', () => {
  const { latest, others } = arrangeBoards(few(boards(2, 0)));

  expect(latest).toBeUndefined();
  expect(others).toHaveLength(2);
});

it('BRD-01 AK1: with an untouched board opened last should lead with the one before', () => {
  const list = boards(3).map((board, index) => ({ ...board, isUntouched: index === 0 }));

  const { latest, others } = arrangeBoards(few(list));

  expect(latest?.id).toBe('1');
  expect(ids(others)).toEqual(['0', '2']);
});

it('BRD-01 AK1: with only untouched boards should offer none to continue with', () => {
  const list = boards(2).map((board) => ({ ...board, isUntouched: true }));

  const { latest, others } = arrangeBoards(few(list));

  expect(latest).toBeUndefined();
  expect(ids(others)).toEqual(['0', '1']);
});

it('BRD-01 AK3: with a short list should show one list', () => {
  expect(arrangeBoards(few(boards(11))).recent).toEqual([]);
});

it('BRD-01 AK3: with a long list should add the recent ones and leave the rest to its own section', () => {
  const { recent, others } = arrangeBoards(many(boards(12)));

  expect(ids(recent)).toEqual(['1', '2', '3', '4']);
  expect(others).toEqual([]);
});

it('BRD-01 AK3: with boards nobody has opened in a long list should not call them recent', () => {
  expect(ids(arrangeBoards(many(boards(12, 3))).recent)).toEqual(['1', '2']);
});

it('BRD-04: with favourites in a short list should show them apart from the others', () => {
  const list = boards(4).map((board, index) => ({ ...board, isFavorite: index === 2 }));

  const { favorites, others } = arrangeBoards(few(list));

  expect(ids(favorites)).toEqual(['2']);
  expect(ids(others)).toEqual(['1', '3']);
});

it('BRD-04: with the last board as a favourite should show it only at the top', () => {
  const list = boards(2).map((board, index) => ({ ...board, isFavorite: index === 0 }));

  const { latest, favorites } = arrangeBoards(few(list));

  expect(latest?.id).toBe('0');
  expect(favorites).toEqual([]);
});

it('BRD-04: with more favourites than there is room for should show four and say that there are more', () => {
  const marked = boards(6).map((board) => ({ ...board, isFavorite: true }));

  const { favorites, hasMoreFavorites, recent } = arrangeBoards(many(marked, marked));

  expect(ids(favorites)).toEqual(['1', '2', '3', '4']);
  expect(hasMoreFavorites).toBe(true);
  expect(recent).toEqual([]);
});

it('BRD-10: with a place where no board leads should keep the last one among the recent', () => {
  const { latest, recent } = arrangeBoards({ ...many(boards(12)), hasLatest: false });

  expect(latest).toBeUndefined();
  expect(ids(recent)).toEqual(['0', '1', '2', '3']);
});
