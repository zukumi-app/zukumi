import type { BoardDetails, BoardSummary } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import * as routes from '../api/routes';
import { moveBoard } from '../teams/routes';
import { useBoards, type BoardsState } from './useBoards';

vi.mock('../api/routes');
vi.mock('../teams/routes');

const first = [{ id: 'a' }] as BoardSummary[];
const all = [{ id: 'a' }, { id: 'b' }] as BoardSummary[];

beforeEach(() => {
  vi.resetAllMocks();
});

it('BRD-01 AK5: with the first page there should show it before the rest has arrived', async () => {
  let finish = (): void => undefined;
  vi.mocked(routes.loadBoards).mockImplementation(async (onPage) => {
    onPage?.(first);
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    onPage?.(all);
    return all;
  });
  const { list, load } = useBoards();

  const loading = load();

  expect(list.value).toEqual({ state: 'ready', boards: first });
  finish();
  await loading;
  expect(list.value).toEqual({ state: 'ready', boards: all });
});

it('with a failure should keep its reason to show it', async () => {
  const error = new Error('unavailable');
  vi.mocked(routes.loadBoards).mockRejectedValue(error);
  const { list, load } = useBoards();

  await load();

  expect(list.value).toEqual({ state: 'failed', error });
});

it('with another attempt should show that it loads instead of the old failure', async () => {
  vi.mocked(routes.loadBoards).mockRejectedValueOnce(new Error('unavailable'));
  const { list, load } = useBoards();
  await load();
  vi.mocked(routes.loadBoards).mockReturnValue(new Promise(() => undefined));

  void load();

  expect(list.value).toEqual({ state: 'loading' });
});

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
const tools = board('1');
const garden = board('2');

async function loaded(): Promise<BoardsState> {
  vi.mocked(routes.loadBoards).mockResolvedValue([tools, garden]);
  const state = useBoards();
  await state.load();
  return state;
}

const boardsOf = ({ list }: BoardsState) =>
  list.value.state === 'ready' ? list.value.boards : list.value.state;

it('BRD-04: with a new favourite should show it before it is saved', async () => {
  vi.mocked(routes.changeFavorite).mockReturnValue(new Promise(() => undefined));
  const state = await loaded();

  void state.setFavorite(tools, true);

  expect(boardsOf(state)).toEqual([{ ...tools, isFavorite: true }, garden]);
  expect(routes.changeFavorite).toHaveBeenCalledExactlyOnceWith(tools.id, true);
});

it('BRD-05 AK1: with a board moved to the trash should take it off the list', async () => {
  const state = await loaded();

  await state.trash(tools);

  expect(routes.moveToTrash).toHaveBeenCalledExactlyOnceWith(tools.id);
  expect(boardsOf(state)).toEqual([garden]);
});

it('BRD-05 AK1: with a refused move to the trash should show the board again', async () => {
  vi.mocked(routes.moveToTrash).mockRejectedValue(new ApiError('forbidden'));
  const state = await loaded();

  const move = state.trash(tools);

  await expect(move).rejects.toThrow('forbidden');
  expect(boardsOf(state)).toEqual([tools, garden]);
});

it('BRD-05 AK1: with a move undone should show the board at its place', async () => {
  const state = await loaded();
  await state.trash(tools);

  await state.restore(tools);

  expect(routes.restoreFromTrash).toHaveBeenCalledExactlyOnceWith(tools.id);
  expect(boardsOf(state)).toEqual([tools, garden]);
});

it('BRD-01: with a board renamed should show the new name at once and save it for its version', async () => {
  const state = await loaded();
  vi.mocked(routes.loadBoard).mockResolvedValue({ version: 7 } as BoardDetails);

  const renaming = state.rename(tools, 'Tool wall');

  expect(state.list.value).toEqual({
    state: 'ready',
    boards: [{ ...tools, name: 'Tool wall' }, garden],
  });
  await renaming;
  expect(routes.changeBoard).toHaveBeenCalledExactlyOnceWith(tools.id, { name: 'Tool wall' }, 7);
});

it('BRD-01: with a new name that cannot be saved should show the old one again', async () => {
  const state = await loaded();
  const failure = new ApiError('forbidden');
  vi.mocked(routes.loadBoard).mockResolvedValue({ version: 7 } as BoardDetails);
  vi.mocked(routes.changeBoard).mockRejectedValue(failure);

  await expect(state.rename(tools, 'Tool wall')).rejects.toBe(failure);

  expect(state.list.value).toEqual({ state: 'ready', boards: [tools, garden] });
});

it('BRD-04 AK2: with a board moved should show it with what the server says about its new place', async () => {
  const state = await loaded();
  const place = { type: 'team', team: 'club', project: null } as const;
  const moved: BoardSummary = { ...tools, right: 'edit' };
  vi.mocked(routes.loadBoards).mockResolvedValue([moved, garden]);

  await state.move(tools, place);

  expect(moveBoard).toHaveBeenCalledExactlyOnceWith(tools.id, place);
  expect(boardsOf(state)).toEqual([moved, garden]);
});

it('BRD-04 AK2: with a refused move should leave the list as it is and report it', async () => {
  const state = await loaded();
  vi.mocked(moveBoard).mockRejectedValue(new ApiError('forbidden'));

  const move = state.move(tools, { type: 'personal' });

  await expect(move).rejects.toThrow('forbidden');
  expect(boardsOf(state)).toEqual([tools, garden]);
});

it('BRD-04: with a list that could not be loaded should save no favourite', async () => {
  const error = new ApiError('offline');
  vi.mocked(routes.loadBoards).mockRejectedValue(error);
  const state = useBoards();
  await state.load();

  await state.setFavorite(tools, true);

  expect(routes.changeFavorite).not.toHaveBeenCalled();
  expect(state.list.value).toEqual({ state: 'failed', error });
});
