import { orderBetween, type Id, type Ranked } from '@zukumi/model';

export interface Entry {
  readonly id: Id;
  readonly value: Ranked;
}

/** By rank, and by id where two have the same one, so that everybody sees one order. */
export function compareEntries(a: Entry, b: Entry): number {
  const byRank = compare(a.value.rank, b.value.rank);
  return byRank === 0 ? compare(a.id, b.id) : byRank;
}

function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Place behind an entry, or before all others without one. `moving` does not count as a neighbour. */
export function rankBehind(entries: readonly Entry[], after: Id | null, moving?: Id): string {
  const others = entries.filter(({ id }) => id !== moving);
  const index = others.findIndex(({ id }) => id === after);
  return orderBetween(others[index]?.value.rank ?? null, others[index + 1]?.value.rank ?? null);
}

/** Place after changing with the neighbour, `null` if there is none that way. */
export function rankMoved(entries: readonly Entry[], id: Id, by: -1 | 1): string | null {
  const index = entries.findIndex((entry) => entry.id === id);
  if (index < 0 || entries[index + by] === undefined) return null;
  const after = entries[by === 1 ? index + 1 : index - 2]?.id ?? null;
  return rankBehind(entries, after, id);
}
