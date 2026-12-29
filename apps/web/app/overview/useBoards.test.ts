import type { BoardSummary, Page } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import * as routes from '../api/routes';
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

it('BRD-01 AK5: with twelve boards should ask only once', async () => {
  const state = await loaded({ visited: page(boards(12)) });

  expect(routes.loadBoards).toHaveBeenCalledExactlyOnceWith({ sort: 'visited' }, null);
  expect(readyList(state)).toMatchObject({ favorites: [], chosen: null });
});

it('BRD-01 AK3: with thirteen boards should ask for favourites and the list as well', async () => {
  const state = await loaded(long);

  expect(routes.loadBoards).toHaveBeenCalledTimes(3);
  expect(readyList(state).favorites).toEqual([garden]);
  expect(chosenIn(state)).toEqual({ state: 'ready', boards: [garden, tools], next: 'second' });
});

it('BRD-01 AK5: with a long list should show the boards visited last before the rest has arrived', async () => {
  vi.mocked(routes.loadBoards).mockImplementation((wanted) =>
    wanted.show === undefined
      ? Promise.resolve(page(boards(13)))
      : Promise.withResolvers<never>().promise,
  );
  const state = useBoards(
    () => ({}),
    () => choice,
  );

  void state.load();

  await vi.waitFor(() => {
    expect(readyList(state)).toMatchObject({ chosen: { state: 'loading' } });
  });
  expect(visitedIn(state)).toHaveLength(13);
});

it('BRD-10 AK2: with a team open should ask only for its boards', async () => {
  answer(long);
  const state = useBoards(
    () => ({ team: 'club' }),
    () => choice,
  );

  await state.load();

  const places = vi.mocked(routes.loadBoards).mock.calls.map(([{ team }]) => team);
  expect(places).toEqual(['club', 'club', 'club']);
});

it('BRD-10 AK4: with the next page there should keep the boards shown before', async () => {
  const state = await loaded(long);
  const before = chosenIn(state).boards;

  await state.loadMore();

  const { boards: now, next } = chosenIn(state);
  expect(now.map(({ id }) => id)).toEqual(['garden', 'tools', 'zoo']);
  expect(now[0]).toBe(before[0]);
  expect(next).toBeNull();
});

it('BRD-10 AK4: with the next page asked for twice should add it once', async () => {
  const state = await loaded(long);

  await Promise.all([state.loadMore(), state.loadMore()]);

  expect(chosenIn(state).boards).toHaveLength(3);
});

it('BRD-10 AK4: with a board renamed behind the next page should list it once, in its new place', async () => {
  const state = await loaded({
    ...long,
    chosen: {
      '': page([garden, tools], 'second'),
      second: page([board('yard'), { ...garden, name: 'zoo' }]),
    },
  });
  vi.mocked(routes.loadBoard).mockResolvedValue(boardDetailsOf({ version: 7 }));
  await state.rename(garden, 'zoo');
  const renamed = chosenIn(state).boards.map(({ id }) => id);

  await state.loadMore();

  expect(renamed).toEqual(['tools', 'garden']);
  expect(chosenIn(state).boards.map(({ id }) => id)).toEqual(['tools', 'yard', 'garden']);
});

it('BRD-10 AK3: with another order still loading should not ask for more with the old position', async () => {
  let current = choice;
  const state = await loaded(long, () => current);
  vi.mocked(routes.loadBoards).mockClear();
  vi.mocked(routes.loadBoards).mockReturnValue(Promise.withResolvers<never>().promise);
  current = { ...choice, sort: 'visited' };

  void state.loadChosen();
  void state.loadMore();

  expect(routes.loadBoards).toHaveBeenCalledExactlyOnceWith(current, null);
});

it('BRD-10 AK3: with another filter still loading should not show the old boards as its result', async () => {
  const state = await loaded(long);
  vi.mocked(routes.loadBoards).mockReturnValue(Promise.withResolvers<never>().promise);

  void state.loadChosen();

  expect(readyList(state)).toMatchObject({ favorites: [garden], chosen: { state: 'loading' } });
});

it('BRD-10 AK3: with a refresh that fails after another choice should keep the newer choice', async () => {
  const state = await loaded(long);
  let refuse = (): void => undefined;
  vi.mocked(routes.loadBoards).mockImplementation((wanted) => {
    if (wanted.show === undefined) return Promise.resolve(long.visited);
    if (wanted.show === 'all') return Promise.resolve(page([tools]));
    return new Promise((_, reject) => {
      refuse = () => {
        reject(new ApiError('offline'));
      };
    });
  });
  const refreshing = state.refresh();
  await vi.waitFor(() => {
    expect(routes.loadBoards).toHaveBeenCalledWith(
      expect.objectContaining({ show: 'favorites' }),
      null,
    );
  });
  await state.loadChosen();

  refuse();
  await refreshing;

  expect(chosenIn(state).boards).toEqual([tools]);
});

it('BRD-10 AK4: with the next page refused should keep what is there and report it', async () => {
  const state = await loaded(long);
  vi.mocked(routes.loadBoards).mockRejectedValue(new ApiError('offline'));

  await expect(state.loadMore()).rejects.toThrow('offline');

  expect(chosenIn(state).boards).toEqual([garden, tools]);
});

it('BRD-10 AK3: with a late answer to an older choice should ignore it', async () => {
  const state = await loaded(long);
  const answers: ((value: Page<BoardSummary>) => void)[] = [];
  vi.mocked(routes.loadBoards).mockImplementation(
    () =>
      new Promise((resolve) => {
        answers.push(resolve);
      }),
  );
  const [older, newer] = [state.loadChosen(), state.loadChosen()];

  answers[1]?.(page([tools]));
  answers[0]?.(page([garden]));
  await Promise.all([older, newer]);

  expect(chosenIn(state).boards).toEqual([tools]);
});

it('BRD-10 AK3: with a choice that cannot be loaded should keep the rest of the page', async () => {
  const state = await loaded(long);
  const error = new ApiError('offline');
  vi.mocked(routes.loadBoards).mockRejectedValue(error);

  await state.loadChosen();

  expect(readyList(state)).toMatchObject({
    favorites: [garden],
    chosen: { state: 'failed', error },
  });
});

it('with a failure should keep its reason to show it', async () => {
  const error = new Error('unavailable');
  vi.mocked(routes.loadBoards).mockRejectedValue(error);
  const state = useBoards(
    () => ({}),
    () => choice,
  );

  await state.load();

  expect(state.list.value).toEqual({ state: 'failed', error });
});

it('with another attempt should show that it loads instead of the old failure', async () => {
  vi.mocked(routes.loadBoards).mockRejectedValueOnce(new Error('unavailable'));
  const { list, load } = useBoards(
    () => ({}),
    () => choice,
  );
  await load();
  vi.mocked(routes.loadBoards).mockReturnValue(Promise.withResolvers<never>().promise);

  void load();

  expect(list.value).toEqual({ state: 'loading' });
});

it('BRD-04: with a new favourite should show it before it is saved', async () => {
  vi.mocked(routes.changeFavorite).mockReturnValue(Promise.withResolvers<never>().promise);
  const state = await loaded();

  void state.setFavorite(tools, true);

  expect(visitedIn(state)).toEqual([{ ...tools, isFavorite: true }, garden]);
  expect(routes.changeFavorite).toHaveBeenCalledExactlyOnceWith(tools.id, true);
});

it('BRD-04: with a favourite changed in a long list should show it in every section, by name', async () => {
  const state = await loaded(long);

  await state.setFavorite(tools, true);

  const marked = { ...tools, isFavorite: true };
  expect(readyList(state).favorites).toEqual([garden, marked]);
  expect(visitedIn(state)[0]).toEqual(marked);
  expect(chosenIn(state).boards).toEqual([garden, marked]);
});

it('BRD-04: with a favourite taken back while only favourites are shown should take it off at once', async () => {
  const favorite = { ...garden, isFavorite: true };
  const state = await loaded({ ...long, favorites: [favorite] }, () => ({
    ...choice,
    show: 'favorites',
  }));

  await state.setFavorite(favorite, false);

  expect(chosenIn(state).boards).toEqual([]);
  expect(readyList(state).favorites).toEqual([]);
});

it('BRD-04: with a favourite that cannot be saved should show the sections as before', async () => {
  vi.mocked(routes.changeFavorite).mockRejectedValue(new ApiError('offline'));
  const state = await loaded(long);

  await expect(state.setFavorite(tools, true)).rejects.toThrow('offline');

  expect(readyList(state).favorites).toEqual([garden]);
  expect(chosenIn(state).boards).toEqual([garden, tools]);
});

it('BRD-10 AK2: with a few boards and the filter asked for should offer them to choose from, and take it back', async () => {
  const few = page([tools, garden]);
  const state = await loaded({ visited: few, chosen: { '': few } });

  await state.offerChoice(true);
  const offered = readyList(state);
  await state.offerChoice(false);

  expect(offered).toMatchObject({ isLong: false, chosen: { boards: [tools, garden] } });
  expect(readyList(state).chosen).toBeNull();
});

it('BRD-10 AK2: with the filter taken back while it loads should not bring it back', async () => {
  const state = await loaded();
  const { promise, resolve } = Promise.withResolvers<Page<BoardSummary>>();
  vi.mocked(routes.loadBoards).mockReturnValue(promise);
  const offering = state.offerChoice(true);

  await state.offerChoice(false);
  resolve(page([garden]));
  await offering;

  expect(readyList(state).chosen).toBeNull();
});

it('BRD-10 AK3: with a choice in the address should show it for a few boards as well', async () => {
  const visited = page([tools, garden]);
  const state = await loaded({ visited, chosen: { '': page([garden]) } }, () => ({
    ...choice,
    text: 'gar',
  }));

  expect(chosenIn(state).boards).toEqual([garden]);
});

it.each([
  [50, null, false],
  [51, null, true],
  [13, 'second', true],
] as const)(
  'BRD-10 AK7: with %i boards and %s to follow should know whether they are too many for tiles',
  async (count, next, isVast) => {
    const state = await loaded({ visited: page(boards(count), next) });

    expect(readyList(state).isVast).toBe(isVast);
  },
);

it('BRD-10 AK7: with one board more than fits into tiles should decide anew only when the page opens again', async () => {
  const state = await loaded({ visited: page(boards(50)) });
  answer({ visited: page(boards(51)) });

  await state.refresh();
  const meanwhile = readyList(state).isVast;
  await state.load();

  expect([meanwhile, readyList(state).isVast]).toEqual([false, true]);
});
