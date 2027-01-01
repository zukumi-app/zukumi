import type { BoardSummary } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { shallowRef } from 'vue';
import { usePicked } from './use-picked';

function board(id: string): BoardSummary {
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
  };
}

it('BRD-04 AK3: with a board picked twice should put it back', () => {
  const picked = usePicked(() => []);
  picked.start();

  picked.toggle(board('a'));
  picked.toggle(board('b'));
  picked.toggle(board('a'));

  expect(picked.boards.value).toEqual([board('b')]);
  expect(picked.has('a')).toBe(false);
});

it('BRD-04 AK3: with 50 boards picked should have no room for another, but let go of one', () => {
  const picked = usePicked(() => []);
  picked.start();
  const accepted = Array.from({ length: 51 }, (_, index) => picked.toggle(board(String(index))));

  const isLetGo = picked.toggle(board('0'));

  expect(accepted.filter(Boolean)).toHaveLength(50);
  expect(accepted.at(-1)).toBe(false);
  expect(isLetGo).toBe(true);
  expect(picked.boards.value).toHaveLength(49);
});

it('BRD-04 AK3: with picking ended should forget what was picked', () => {
  const picked = usePicked(() => []);
  picked.start();
  picked.toggle(board('a'));

  picked.stop();

  expect(picked.isPicking.value).toBe(false);
  expect(picked.boards.value).toEqual([]);
});

it('BRD-04 AK5: with some boards refused should keep only those picked', () => {
  const picked = usePicked(() => []);
  picked.start();
  for (const id of ['a', 'b', 'c']) picked.toggle(board(id));

  picked.keep(['b']);

  expect(picked.boards.value).toEqual([board('b')]);
  expect(picked.isPicking.value).toBe(true);
});

it('BRD-04 AK5: with other rights and another place since the choice should know the current ones', () => {
  const shown = shallowRef([board('a'), board('b')]);
  const picked = usePicked(() => shown.value);
  picked.start();
  for (const each of shown.value) picked.toggle(each);
  const moved: BoardSummary = {
    ...board('b'),
    right: 'view',
    place: {
      type: 'team',
      team: { id: 'club', name: 'Club', color: 'berry', sign: 'leaf' },
      project: null,
    },
  };

  shown.value = [moved];

  expect(picked.boards.value).toEqual([board('a'), moved]);
});
