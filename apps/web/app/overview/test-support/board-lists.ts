import type { BoardSummary, Page } from '@zukumi/model/service';
import { vi } from 'vitest';
import * as routes from '../../api/routes';
import type { ReadyChoice, ReadyList } from '../board-list';
import type { BoardChoice } from '../choice';
import { useBoards, type BoardsState } from '../useBoards';

export function board(id: string, more: Partial<BoardSummary> = {}): BoardSummary {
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
    ...more,
  };
}

export const page = (items: BoardSummary[], next: string | null = null): Page<BoardSummary> => ({
  items,
  next,
});

export const boards = (count: number, prefix = 'b'): BoardSummary[] =>
  Array.from({ length: count }, (_, index) => board(`${prefix}${String(index)}`));

export const tools = board('tools');

export const garden = board('garden');

/** By name, which asks for a list of its own. */
export const choice: BoardChoice = { show: 'all', sort: 'name', text: '' };

interface Answers {
  readonly visited: Page<BoardSummary>;
  readonly favorites?: BoardSummary[];
  /** By position, `''` for the first page. */
  readonly chosen?: Readonly<Record<string, Page<BoardSummary>>>;
}

export function answer({ visited, favorites = [], chosen = {} }: Answers): void {
  vi.mocked(routes.loadBoards).mockImplementation((wanted, cursor) => {
    if (wanted.show === 'favorites') return Promise.resolve(page(favorites));
    if (wanted.show === undefined) return Promise.resolve(visited);
    return Promise.resolve(chosen[cursor ?? ''] ?? page([]));
  });
}

export async function loaded(
  answers: Answers = { visited: page([tools, garden]) },
  chosen: () => BoardChoice = () => choice,
): Promise<BoardsState> {
  answer(answers);
  const state = useBoards(() => ({}), chosen);
  await state.load();
  return state;
}

/** Longer than a page, so the favourites come with an answer of their own. */
export const long: Answers = {
  visited: page([tools, ...boards(12)], 'further'),
  favorites: [garden],
  chosen: { '': page([garden, tools], 'second'), second: page([board('zoo')]) },
};

export function readyList({ list }: BoardsState): ReadyList {
  if (list.value.state !== 'ready') throw new Error(`The list is ${list.value.state}`);
  return list.value;
}

export const visitedIn = (state: BoardsState): readonly BoardSummary[] => readyList(state).visited;

export function chosenIn(state: BoardsState): ReadyChoice {
  const { chosen } = readyList(state);
  if (chosen.state !== 'ready') throw new Error('Nothing is chosen');
  return chosen;
}

export function forgetAnswers(): void {
  vi.resetAllMocks();
}
