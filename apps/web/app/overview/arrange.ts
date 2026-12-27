import type { BoardSummary } from '@zukumi/model';

export interface ArrangedBoards {
  /** The board opened last, leaving out those nobody has put anything on. */
  readonly latest: BoardSummary | undefined;
  readonly favorites: readonly BoardSummary[];
  /** Further boards opened lately, only if the whole list is too long to scan. */
  readonly recent: readonly BoardSummary[];
  /** The rest by last visit. In a long list everything by name, including what is shown above. */
  readonly others: readonly BoardSummary[];
  readonly isLong: boolean;
}

const longList = 12;
const recentCount = 4;

/** Expects the boards as the server sends them: the one visited last comes first. */
export function arrangeBoards(boards: readonly BoardSummary[], language: string): ArrangedBoards {
  const latest = boards.find(({ visitedAt, isUntouched }) => visitedAt !== null && !isUntouched);
  const others = boards.filter((board) => board !== latest);
  const favorites = others.filter(({ isFavorite }) => isFavorite);
  const usual = others.filter(({ isFavorite }) => !isFavorite);
  if (boards.length < longList) {
    return { latest, favorites, recent: [], others: usual, isLong: false };
  }

  const { compare } = new Intl.Collator(language, { numeric: true });
  return {
    latest,
    favorites,
    recent: usual.filter(({ visitedAt }) => visitedAt !== null).slice(0, recentCount),
    others: others.toSorted((a, b) => compare(a.name, b.name)),
    isLong: true,
  };
}
