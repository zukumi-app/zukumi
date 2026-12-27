import type { BoardSummary, Id } from '@zukumi/model';
import { isOwnPlace } from '../teams/place';

export const boardFilters = ['all', 'favorites', 'own', 'shared'] as const;
export const boardOrders = ['name', 'visited'] as const;

/** Which boards of a long list are shown, and in which order. */
export interface BoardChoice {
  readonly show: (typeof boardFilters)[number];
  readonly sort: (typeof boardOrders)[number];
}

/** The address keeps the choice, so that it is still there after a visit to a board. */
export function readChoice(query: Readonly<Record<string, unknown>>): BoardChoice {
  return {
    show: boardFilters.find((filter) => filter === query.show) ?? 'all',
    sort: boardOrders.find((order) => order === query.sort) ?? 'name',
  };
}

/** Expects the boards by name. */
export function chooseBoards(
  boards: readonly BoardSummary[],
  { show, sort }: BoardChoice,
  person: Id | undefined,
): readonly BoardSummary[] {
  const shown = boards.filter(({ place, isFavorite }) => {
    switch (show) {
      case 'all':
        return true;
      case 'favorites':
        return isFavorite;
      case 'own':
        return isOwnPlace(place, person);
      case 'shared':
        return place.type === 'personal' && !isOwnPlace(place, person);
    }
  });
  if (sort === 'name') return shown;
  const timeOf = ({ visitedAt }: BoardSummary) => (visitedAt === null ? 0 : Date.parse(visitedAt));
  return shown.toSorted((a, b) => timeOf(b) - timeOf(a));
}
