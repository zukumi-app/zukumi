import type { BoardSummary } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import * as routes from '../api/routes';
import { moveBoard } from '../teams/routes';
import { useBoards } from './useBoards';
import { boardDetailsOf } from '../session/test-support';
import {
  board,
  page,
  boards,
  tools,
  garden,
  choice,
  answer,
  loaded,
  long,
  readyList,
  visitedIn,
  chosenIn,
  forgetAnswers,
} from './test-support/board-lists';

vi.mock('../api/routes');

vi.mock('../teams/routes');

beforeEach(forgetAnswers);

it('BRD-05 AK1: with a board moved to the trash should take it off every section', async () => {
  const state = await loaded(long);

  await state.trash(tools);

  expect(routes.moveToTrash).toHaveBeenCalledExactlyOnceWith(tools.id);
  expect(visitedIn(state)).toHaveLength(12);
  expect(chosenIn(state).boards).toEqual([garden]);
});

it('BRD-05 AK1: with a refused move to the trash should show the board again', async () => {
  vi.mocked(routes.moveToTrash).mockRejectedValue(new ApiError('forbidden'));
  const state = await loaded();

  const move = state.trash(tools);

  await expect(move).rejects.toThrow('forbidden');
  expect(visitedIn(state)).toEqual([tools, garden]);
});

it('BRD-04: with a favourite set while the list loads anew should still show it afterwards', async () => {
  const state = await loaded(long);
  const refreshing = state.refresh();
  await state.setFavorite(tools, true);

  await refreshing;

  expect(chosenIn(state).boards).toEqual([garden, { ...tools, isFavorite: true }]);
  expect(readyList(state).favorites.map(({ id }) => id)).toEqual(['garden', 'tools']);
});

it('BRD-04 AK3: with a star taken off and given again should show the board among the favourites', async () => {
  let chosen = choice;
  const state = await loaded(long, () => chosen);
  await state.setFavorite(garden, false);
  await state.setFavorite(garden, true);
  const starred = { ...garden, isFavorite: true };
  answer({ ...long, favorites: [starred] });

  chosen = { ...choice, show: 'favorites' };
  await state.loadChosen();

  expect(chosenIn(state).boards).toEqual([starred]);
});

it('BRD-01: with a board renamed by somebody else afterwards should show the latest name', async () => {
  const state = await loaded(long);
  vi.mocked(routes.loadBoard).mockResolvedValue(boardDetailsOf({ name: tools.name }));
  await state.rename(tools, 'Tool wall');
  const renamed = { ...tools, name: 'Workbench' };
  answer({ ...long, chosen: { '': page([garden, renamed]) } });

  await state.loadChosen();

  expect(chosenIn(state).boards).toEqual([garden, renamed]);
});

it('BRD-05 AK1: with a board moved to the trash while another choice loads should not bring it back', async () => {
  const state = await loaded(long);
  const choosing = state.loadChosen();
  await state.trash(tools);

  await choosing;

  expect(chosenIn(state).boards).toEqual([garden]);
  expect(visitedIn(state)).not.toContain(tools);
});

it('BRD-05 AK1: with a refused move to the trash after more boards have arrived should lose none of them', async () => {
  const state = await loaded(long);
  let refuse = (): void => undefined;
  vi.mocked(routes.moveToTrash).mockReturnValue(
    new Promise((_, reject) => {
      refuse = () => {
        reject(new ApiError('forbidden'));
      };
    }),
  );
  const move = state.trash(garden);
  await state.loadMore();
  answer({ ...long, chosen: { '': page([garden, tools, board('zoo')]) } });

  refuse();

  await expect(move).rejects.toThrow('forbidden');
  expect(chosenIn(state).boards.map(({ id }) => id)).toEqual(['garden', 'tools', 'zoo']);
});

it('BRD-05 AK1: with a move undone should show the board at its place', async () => {
  const state = await loaded();
  await state.trash(tools);

  await state.restore(tools);

  expect(routes.restoreFromTrash).toHaveBeenCalledExactlyOnceWith(tools.id);
  expect(visitedIn(state)).toEqual([tools, garden]);
});

it('BRD-01: with a board renamed should show the new name at once and save it for its version', async () => {
  const state = await loaded();
  vi.mocked(routes.loadBoard).mockResolvedValue(boardDetailsOf({ name: tools.name, version: 7 }));

  const renaming = state.rename(tools, 'Tool wall');

  expect(visitedIn(state)).toEqual([{ ...tools, name: 'Tool wall' }, garden]);
  await renaming;
  expect(routes.changeBoard).toHaveBeenCalledExactlyOnceWith(tools.id, { name: 'Tool wall' }, 7);
});

it('BRD-10 AK3: with a match renamed to something else should take it off the matches', async () => {
  const state = await loaded(long, () => ({ ...choice, text: 'o' }));
  vi.mocked(routes.loadBoard).mockResolvedValue(boardDetailsOf({ name: tools.name }));
  answer({ ...long, chosen: { '': page([garden]) } });

  await state.rename(tools, 'Budget');

  expect(chosenIn(state).boards).toEqual([garden]);
});

it('BRD-01: with a new name that cannot be saved should show the old one again', async () => {
  const state = await loaded();
  const failure = new ApiError('forbidden');
  vi.mocked(routes.loadBoard).mockResolvedValue(boardDetailsOf({ name: tools.name, version: 7 }));
  vi.mocked(routes.changeBoard).mockRejectedValue(failure);

  await expect(state.rename(tools, 'Tool wall')).rejects.toBe(failure);

  expect(visitedIn(state)).toEqual([tools, garden]);
});

it('BRD-01: with a board somebody else has renamed meanwhile should keep and show their name', async () => {
  const state = await loaded();
  const renamed = { ...tools, name: 'Workbench' };
  vi.mocked(routes.loadBoard).mockResolvedValue(boardDetailsOf({ name: renamed.name }));
  answer({ visited: page([renamed, garden]) });

  await expect(state.rename(tools, 'Tool wall')).rejects.toThrow('version_mismatch');

  expect(routes.changeBoard).not.toHaveBeenCalled();
  expect(visitedIn(state)).toEqual([renamed, garden]);
});

it('BRD-01: with the same name again after a lost answer should take it as saved', async () => {
  const state = await loaded();
  vi.mocked(routes.loadBoard).mockResolvedValue(boardDetailsOf({ name: 'Tool wall' }));

  await state.rename(tools, 'Tool wall');

  expect(routes.changeBoard).not.toHaveBeenCalled();
  expect(visitedIn(state)).toEqual([{ ...tools, name: 'Tool wall' }, garden]);
});

it('BRD-01: with a second name before the first is saved should save both in order', async () => {
  const state = await loaded();
  let saved = tools.name;
  vi.mocked(routes.loadBoard).mockImplementation(() =>
    Promise.resolve(boardDetailsOf({ name: saved })),
  );
  vi.mocked(routes.changeBoard).mockImplementation((_board, { name }) => {
    saved = name ?? saved;
    return Promise.resolve(boardDetailsOf({ name: saved }));
  });

  const first = state.rename(tools, 'Tool wall');
  const second = state.rename({ ...tools, name: 'Tool wall' }, 'Workbench');
  await Promise.all([first, second]);

  expect(saved).toBe('Workbench');
  expect(visitedIn(state)).toEqual([{ ...tools, name: 'Workbench' }, garden]);
});

it('BRD-04 AK2: with a board moved should show it with what the server says about its new place', async () => {
  const state = await loaded();
  const place = { type: 'team', team: 'club', project: null } as const;
  const moved: BoardSummary = { ...tools, right: 'edit' };
  answer({ visited: page([moved, garden]) });

  await state.move(tools, place);

  expect(moveBoard).toHaveBeenCalledExactlyOnceWith(tools.id, place);
  expect(visitedIn(state)).toEqual([moved, garden]);
});

it('BRD-10 AK4: with a board moved after more pages were shown should load as many again', async () => {
  const full = boards(100, 'first');
  const state = await loaded({
    ...long,
    chosen: { '': page(full, 'second'), second: page([board('zoo')]) },
  });
  await state.loadMore();

  await state.move(tools, { type: 'personal' });

  expect(chosenIn(state).boards).toHaveLength(101);
});

it('BRD-04 AK2: with a refused move should leave the list as it is and report it', async () => {
  const state = await loaded();
  vi.mocked(moveBoard).mockRejectedValue(new ApiError('forbidden'));

  const move = state.move(tools, { type: 'personal' });

  await expect(move).rejects.toThrow('forbidden');
  expect(visitedIn(state)).toEqual([tools, garden]);
});

it('BRD-04 AK5: with one of several moves refused should move the others and name the refused one', async () => {
  const state = await loaded();
  vi.mocked(moveBoard).mockRejectedValueOnce(new ApiError('forbidden'));

  const outcome = await state.moveAll([tools, garden], { type: 'personal' });

  expect(outcome).toEqual({ left: [tools], reason: null });
  expect(vi.mocked(moveBoard).mock.calls.map(([id]) => id)).toEqual(['tools', 'garden']);
});

it('BRD-04 AK4: with several boards moved to the trash and back should show all of them again', async () => {
  const state = await loaded();
  answer({ visited: page([]) });
  await state.trashAll([tools, garden]);
  const during = visitedIn(state);
  answer({ visited: page([tools, garden]) });

  const { left } = await state.restoreAll([tools, garden]);

  expect(during).toEqual([]);
  expect(left).toEqual([]);
  expect(routes.restoreFromTrash).toHaveBeenCalledTimes(2);
  expect(visitedIn(state)).toEqual([tools, garden]);
});

it('BRD-04 AK4: with several boards moved to the trash should take each off the list when it is its turn', async () => {
  const state = await loaded();
  const { promise, resolve } = Promise.withResolvers<undefined>();
  vi.mocked(routes.moveToTrash).mockResolvedValueOnce(undefined).mockReturnValueOnce(promise);
  const done: number[] = [];
  const trashing = state.trashAll([tools, garden], (count) => {
    done.push(count);
  });
  await vi.waitFor(() => {
    expect(routes.moveToTrash).toHaveBeenCalledTimes(2);
  });
  const during = [visitedIn(state), [...done]];

  resolve(undefined);
  await trashing;

  expect(during).toEqual([[], [1]]);
  expect(done).toEqual([1, 2]);
});

it('BRD-04 AK5: with the connection gone after the first board should keep the others on the list', async () => {
  const state = await loaded();
  const error = new ApiError('offline');
  vi.mocked(routes.moveToTrash).mockResolvedValueOnce(undefined).mockRejectedValue(error);
  vi.mocked(routes.loadBoards).mockRejectedValue(error);

  const outcome = await state.trashAll([tools, garden]);

  expect(outcome).toEqual({ left: [garden], reason: error });
  expect(visitedIn(state)).toEqual([garden]);
});

it('BRD-04 AK5: with the server failing after the first board has moved should show its new place', async () => {
  const state = await loaded();
  vi.mocked(moveBoard).mockRejectedValue(new ApiError('unavailable'));
  vi.mocked(moveBoard).mockResolvedValueOnce(boardDetailsOf({ id: tools.id }));
  const moved: BoardSummary = { ...tools, right: 'edit' };
  answer({ visited: page([moved, garden]) });

  await state.moveAll([tools, garden], { type: 'personal' });

  await vi.waitFor(() => {
    expect(visitedIn(state)).toEqual([moved, garden]);
  });
});

it('BRD-04 AK4: with the list loading anew meanwhile should still move every board to the trash', async () => {
  const state = await loaded();
  vi.mocked(routes.loadBoards).mockReturnValue(Promise.withResolvers<never>().promise);
  void state.load();

  void state.trashAll([tools, garden]);

  await vi.waitFor(() => {
    expect(routes.moveToTrash).toHaveBeenCalledTimes(2);
  });
});

it('BRD-04: with a list that could not be loaded should save no favourite', async () => {
  const error = new ApiError('offline');
  vi.mocked(routes.loadBoards).mockRejectedValue(error);
  const state = useBoards(
    () => ({}),
    () => choice,
  );
  await state.load();

  await state.setFavorite(tools, true);

  expect(routes.changeFavorite).not.toHaveBeenCalled();
  expect(state.list.value).toEqual({ state: 'failed', error });
});
