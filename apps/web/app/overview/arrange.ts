import type { BoardSummary } from '@zukumi/model/service';

/** From this number on, a place has too many boards to scan. */
export const longList = 13;
/** With more boards than this, small pictures make the way too long. */
export const mostTiles = 50;
/** Of a section that only leads to the most familiar boards. */
const fewCount = 4;

export interface GivenBoards {
  /** The board visited last comes first. All boards of the place unless the list is long. */
  readonly visited: readonly BoardSummary[];
  readonly favorites: readonly BoardSummary[];
  readonly isLong: boolean;
  /** Whether one board leads all others. */
  readonly hasLatest: boolean;
}

export interface ArrangedBoards {
  /** The board opened last, leaving out those nobody has put anything on. */
  readonly latest: BoardSummary | undefined;
  readonly favorites: readonly BoardSummary[];
  /** There are favourites that have no room here. */
  readonly hasMoreFavorites: boolean;
  /** Further boards opened lately, only if the whole list is too long to scan. */
  readonly recent: readonly BoardSummary[];
  /** The rest by last visit. Empty for a long list, which has a section of its own. */
  readonly others: readonly BoardSummary[];
}

export function arrangeBoards({
  visited,
  favorites,
  isLong,
  hasLatest,
}: GivenBoards): ArrangedBoards {
  const latest = hasLatest
    ? visited.find(({ visitedAt, isUntouched }) => visitedAt !== null && !isUntouched)
    : undefined;
  const rest = visited.filter((board) => board !== latest);
  const usual = rest.filter(({ isFavorite }) => !isFavorite);
  if (!isLong) {
    return {
      latest,
      favorites: rest.filter(({ isFavorite }) => isFavorite),
      hasMoreFavorites: false,
      recent: [],
      others: usual,
    };
  }
  const further = favorites.filter(({ id }) => id !== latest?.id);
  return {
    latest,
    favorites: further.slice(0, fewCount),
    hasMoreFavorites: further.length > fewCount,
    recent: usual.filter(({ visitedAt }) => visitedAt !== null).slice(0, fewCount),
    others: [],
  };
}
