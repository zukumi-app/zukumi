import type { Shuffle } from './sorting.ts';

/** How many groups there are, or how many belong to one at most. */
export type GroupSplit = { readonly groups: number } | { readonly size: number };

/**
 * Puts everybody into a group by chance. The sizes differ by one at most, and nobody is left over. No
 * group is empty, so there may be fewer than asked for.
 */
export function randomGroups<T>(people: readonly T[], split: GroupSplit, shuffle: Shuffle): T[][] {
  const wanted = 'groups' in split ? split.groups : Math.ceil(people.length / split.size);
  const count = Math.min(people.length, Math.max(1, Math.floor(wanted)));
  const mixed = shuffle(people);
  return Array.from({ length: count }, (_, group) =>
    mixed.filter((_person, index) => index % count === group),
  );
}
