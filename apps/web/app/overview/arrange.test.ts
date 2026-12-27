import type { BoardSummary } from '@zukumi/model';
import { expect, it } from 'vitest';
import { arrangeBoards } from './arrange';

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

const ids = (list: readonly BoardSummary[]) => list.map(({ id }) => id);

it('BRD-01 AK1: with visited boards should lead with the last one and keep the order', () => {
  const { latest, others } = arrangeBoards(boards(3), 'en');

  expect(latest?.id).toBe('0');
  expect(ids(others)).toEqual(['1', '2']);
});

it('BRD-01 AK1: with boards that were never opened should offer none to continue with', () => {
  const { latest, others } = arrangeBoards(boards(2, 0), 'en');

  expect(latest).toBeUndefined();
  expect(others).toHaveLength(2);
});

it('BRD-01 AK1: with an untouched board opened last should lead with the one before', () => {
  const list = boards(3).map((board, index) => ({ ...board, isUntouched: index === 0 }));

  const { latest, others } = arrangeBoards(list, 'en');

  expect(latest?.id).toBe('1');
  expect(ids(others)).toEqual(['0', '2']);
});

it('BRD-01 AK1: with only untouched boards should offer none to continue with', () => {
  const list = boards(2).map((board) => ({ ...board, isUntouched: true }));

  const { latest, others } = arrangeBoards(list, 'en');

  expect(latest).toBeUndefined();
  expect(ids(others)).toEqual(['0', '1']);
});

it('BRD-01 AK3: with eleven boards should show one list', () => {
  expect(arrangeBoards(boards(11), 'en').recent).toEqual([]);
});

it('BRD-01 AK3: with twelve boards should add the recent ones and sort the rest by name', () => {
  const { recent, others } = arrangeBoards(boards(12), 'en');

  expect(ids(recent)).toEqual(['1', '2', '3', '4']);
  expect(others.map(({ name }) => name).slice(0, 3)).toEqual(['Board 1', 'Board 2', 'Board 3']);
  expect(others).toHaveLength(11);
});

it('BRD-04: with favourites in a short list should show them apart from the others', () => {
  const list = boards(4).map((board, index) => ({ ...board, isFavorite: index === 2 }));

  const { favorites, others } = arrangeBoards(list, 'en');

  expect(ids(favorites)).toEqual(['2']);
  expect(ids(others)).toEqual(['1', '3']);
});

it('BRD-04: with the last board as a favourite should show it only at the top', () => {
  const list = boards(2).map((board, index) => ({ ...board, isFavorite: index === 0 }));

  const { latest, favorites } = arrangeBoards(list, 'en');

  expect(latest?.id).toBe('0');
  expect(favorites).toEqual([]);
});

it('SPR-05 AK2: with umlauts in names should sort by the rules of the language', () => {
  const list = boards(12).map((board, index) => ({
    ...board,
    name: ['Zebra', 'Öl', 'Ofen'][index] ?? 'Zz',
  }));

  const names = arrangeBoards(list, 'de').others.map(({ name }) => name);

  expect(names.slice(0, 2)).toEqual(['Ofen', 'Öl']);
});
