import { expect, it } from 'vitest';
import { randomGroups, type GroupSplit } from './groups.ts';
import type { Shuffle } from './sorting.ts';

const reversed: Shuffle = (items) => items.toReversed();

function peopleOf(count: number): string[] {
  return Array.from({ length: count }, (_, index) => String(index));
}

it.each<[number, GroupSplit, number[]]>([
  [10, { groups: 3 }, [4, 3, 3]],
  [10, { size: 4 }, [4, 3, 3]],
  [9, { size: 3 }, [3, 3, 3]],
  [2, { groups: 5 }, [1, 1]],
  [3, { size: 20 }, [3]],
  [0, { groups: 3 }, []],
])('WRK-10 AK1: with %i people and %o should make even groups', (count, split, sizes) => {
  const groups = randomGroups(peopleOf(count), split, reversed);

  expect(groups.map(({ length }) => length)).toEqual(sizes);
});

it('WRK-10 AK1: with everybody in a group should use the order of the shuffle and miss nobody', () => {
  const groups = randomGroups(peopleOf(5), { groups: 2 }, reversed);

  expect(groups).toEqual([
    ['4', '2', '0'],
    ['3', '1'],
  ]);
});
