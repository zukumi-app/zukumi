import { limits } from '@zukumi/model';
import type { BoardSummary } from '@zukumi/model/service';

export type Boards = readonly BoardSummary[];

/** What the person has chosen to see of a long list, page by page. */
export interface ReadyChoice {
  readonly state: 'ready';
  readonly boards: Boards;
  /** Position of the next page, `null` if everything is there. */
  readonly next: string | null;
}

export type ChosenBoards =
  | { readonly state: 'loading' }
  | ReadyChoice
  | { readonly state: 'failed'; readonly error: unknown };

export interface ReadyList {
  readonly state: 'ready';
  /** The one visited last comes first. All boards of the place if there are only a few. */
  readonly visited: Boards;
  /** By name, only for a long list. */
  readonly favorites: Boards;
  /** `null` if there are only a few boards and the person has not asked to choose from them. */
  readonly chosen: ChosenBoards | null;
  readonly isLong: boolean;
  /** Too many for tiles. Stays as it was when the page opened, so that the look does not change. */
  readonly isVast: boolean;
}

export type BoardList =
  { readonly state: 'loading' } | ReadyList | { readonly state: 'failed'; readonly error: unknown };

/** Same rules as on the server, which are neutral between languages. */
const byName = new Intl.Collator('und', { numeric: true });

function sorted(boards: Boards): Boards {
  return boards.toSorted((a, b) => byName.compare(a.name, b.name));
}

/** The same board can be in several parts of the page. */
function everywhere(list: ReadyList, apply: (boards: Boards) => Boards): ReadyList {
  return withChosen(
    { ...list, visited: apply(list.visited), favorites: apply(list.favorites) },
    apply,
  );
}

/** Changes the part the person has chosen, if it is there. */
function withChosen(list: ReadyList, apply: (boards: Boards) => Boards): ReadyList {
  const { chosen } = list;
  return chosen?.state === 'ready'
    ? { ...list, chosen: { ...chosen, boards: apply(chosen.boards) } }
    : list;
}

/** A board that has moved within the list since then is on the new page as well. The newer one counts. */
export function joined(boards: Boards, more: Boards): Boards {
  const arrived = new Set(more.map(({ id }) => id));
  return [...boards.filter(({ id }) => !arrived.has(id)), ...more];
}

/** With only favourites shown, one that is none any more leaves the list. */
export function withFavorite(
  list: ReadyList,
  board: BoardSummary,
  isFavorite: boolean,
  showsFavorites: boolean,
): ReadyList {
  const marked = everywhere(list, (boards) =>
    boards.map((entry) => (entry.id === board.id ? { ...entry, isFavorite } : entry)),
  );
  if (marked.chosen === null) return marked;
  const others = marked.favorites.filter(({ id }) => id !== board.id);
  const favorites = sorted(isFavorite ? [...others, { ...board, isFavorite }] : others);
  const changed = { ...marked, favorites };
  return showsFavorites && !isFavorite
    ? withChosen(changed, (boards) => boards.filter(({ id }) => id !== board.id))
    : changed;
}

export function withName(
  list: ReadyList,
  board: BoardSummary,
  name: string,
  isByName: boolean,
): ReadyList {
  const renamed = everywhere(list, (boards) =>
    boards.map((entry) => (entry.id === board.id ? { ...entry, name } : entry)),
  );
  const changed = { ...renamed, favorites: sorted(renamed.favorites) };
  return isByName ? withChosen(changed, sorted) : changed;
}

export function without(list: ReadyList, board: BoardSummary): ReadyList {
  return everywhere(list, (boards) => boards.filter(({ id }) => id !== board.id));
}

/** As many pages as the person has asked for stay on the page. */
export function pagesIn(list: BoardList): number {
  if (list.state !== 'ready' || list.chosen?.state !== 'ready') return 1;
  return Math.max(1, Math.ceil(list.chosen.boards.length / limits.itemsPerPage));
}
