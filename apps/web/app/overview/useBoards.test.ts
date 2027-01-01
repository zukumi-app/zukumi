import type { BoardSummary, Page } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import * as routes from '../api/routes';
import { useBoards } from './useBoards';
import { usualChoice } from './choice';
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

it('BRD-01 AK5: with nothing chosen should ask only once and show what has arrived', async () => {
  const state = await loaded({ visited: page([tools, garden]) }, () => usualChoice);

  expect(routes.loadBoards).toHaveBeenCalledExactlyOnceWith({ sort: 'visited' }, null);
  expect(chosenIn(state)).toEqual({ state: 'ready', boards: [tools, garden], next: null });
});

it('BRD-10 AK4: with nothing chosen should go on behind the first page, also after a refresh', async () => {
  const [first, second] = [boards(100, 'first'), [board('zoo')]];
  const all = { '': page(first, 'further'), further: page(second) };
  const state = await loaded({ visited: all[''], chosen: all }, () => usualChoice);

  await state.loadMore();
  const before = chosenIn(state).boards;
  await state.refresh();

  expect(before).toEqual([...first, ...second]);
  expect(chosenIn(state)).toEqual({ state: 'ready', boards: before, next: null });
});

it('BRD-10 AK4: with a board moving to the next page during a refresh should show it once', async () => {
  const [moving, zoo] = [board('moving'), board('zoo')];
  const first = [...boards(99), moving];
  const state = await loaded({
    ...long,
    chosen: { '': page(first, 'second'), second: page([zoo]) },
  });
  await state.loadMore();
  const renamed = { ...moving, name: 'yard' };
  answer({ ...long, chosen: { '': page(first, 'second'), second: page([renamed, zoo]) } });

  await state.refresh();

  expect(chosenIn(state).boards).toEqual([...boards(99), renamed, zoo]);
});

it('BRD-01 AK3: with more boards than a page should ask for favourites and the list as well', async () => {
  const state = await loaded(long);

  expect(routes.loadBoards).toHaveBeenCalledTimes(3);
  expect(routes.loadBoards).toHaveBeenCalledWith(
    { show: 'favorites', sort: 'visited', people: 'none' },
    null,
  );
  expect(readyList(state).favorites).toEqual([garden]);
  expect(chosenIn(state)).toEqual({ state: 'ready', boards: [garden, tools], next: 'second' });
});

it('BRD-01 AK5: with thirteen boards should take the favourites from them', async () => {
  const [zoo, attic] = [board('zoo', { isFavorite: true }), board('attic', { isFavorite: true })];

  const state = await loaded({ visited: page([zoo, attic, ...boards(11)]) });

  expect(routes.loadBoards).toHaveBeenCalledTimes(2);
  expect(readyList(state).favorites).toEqual([zoo, attic]);
});

it('BRD-01 AK5: with a favourite on the first of several pages should not ask for others', async () => {
  const favorite = board('zoo', { isFavorite: true });

  const state = await loaded({ ...long, visited: page([favorite, ...boards(12)], 'further') });

  expect(routes.loadBoards).toHaveBeenCalledTimes(2);
  expect(readyList(state).favorites).toEqual([favorite]);
});

it('BRD-04: with the last known favourite taken back should find out about those on later pages', async () => {
  const favorite = board('zoo', { isFavorite: true });
  const state = await loaded({ ...long, visited: page([favorite, tools], 'further') });
  answer({ ...long, visited: page([board('zoo'), tools], 'further') });

  await state.setFavorite(favorite, false);

  await vi.waitFor(() => {
    expect(readyList(state).favorites).toEqual([garden]);
  });
});

it('BRD-04: with the last known favourite in the trash should find out about those on later pages', async () => {
  const favorite = board('zoo', { isFavorite: true });
  const state = await loaded({ ...long, visited: page([favorite, tools], 'further') });
  answer({ ...long, visited: page([tools], 'further') });

  await state.trash(favorite);

  await vi.waitFor(() => {
    expect(readyList(state).favorites).toEqual([garden]);
  });
});

it('BRD-04: with a saved favourite and no answer about others should keep the list', async () => {
  const favorite = board('zoo', { isFavorite: true });
  const state = await loaded({ ...long, visited: page([favorite, tools], 'further') });
  vi.mocked(routes.loadBoards).mockClear().mockRejectedValue(new ApiError('offline'));

  await state.setFavorite(favorite, false);
  await vi.waitFor(() => {
    expect(routes.loadBoards).toHaveBeenCalledOnce();
  });
  await new Promise((resolve) => {
    setTimeout(resolve);
  });

  expect(chosenIn(state).boards).toEqual([garden, tools]);
});

it('BRD-01 AK5: with favourites still on their way should wait, so that nothing moves later', async () => {
  const { promise, resolve } = Promise.withResolvers<Page<BoardSummary>>();
  answer(long);
  const known = vi.mocked(routes.loadBoards).getMockImplementation();
  vi.mocked(routes.loadBoards).mockImplementation((wanted, cursor) =>
    wanted.show === 'favorites' ? promise : (known?.(wanted, cursor) ?? Promise.resolve(page([]))),
  );
  const state = useBoards(
    () => ({}),
    () => choice,
  );
  const loading = state.load();
  await vi.waitFor(() => {
    expect(routes.loadBoards).toHaveBeenCalledTimes(3);
  });
  const before = state.list.value.state;

  resolve(page([garden]));
  await loading;

  expect(before).toBe('loading');
  expect(readyList(state).favorites).toEqual([garden]);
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
  vi.mocked(routes.loadBoard).mockResolvedValue(boardDetailsOf({ name: garden.name, version: 7 }));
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

it('BRD-10 AK3: with another choice loading later should not count as the page arriving again', async () => {
  const state = await loaded(long);
  vi.mocked(routes.loadBoards).mockReturnValue(Promise.withResolvers<never>().promise);

  void state.loadChosen();
  const isArrivingWithChoice = state.isArriving.value;
  void state.load();

  expect([isArrivingWithChoice, state.isArriving.value]).toEqual([false, true]);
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

it('BRD-04: with a favourite changed in a long list should show it in every section', async () => {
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

it('BRD-10 AK3: with a choice in the address should show it for a few boards as well', async () => {
  const visited = page([tools, garden]);
  const state = await loaded({ visited, chosen: { '': page([garden]) } }, () => ({
    ...choice,
    text: 'gar',
  }));

  expect(chosenIn(state).boards).toEqual([garden]);
});

it('BRD-10 AK3: with a choice among a few boards should not wait for favourites nobody sees', async () => {
  answer({ visited: page([tools, garden]), chosen: { '': page([garden]) } });
  const wanted = { ...choice, text: 'gar' };
  const state = useBoards(
    () => ({}),
    () => wanted,
  );

  await state.load();

  const filters = vi.mocked(routes.loadBoards).mock.calls.map(([{ show }]) => show);
  expect(filters).toEqual([undefined, 'all']);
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

it.each([
  ['rows', 51, 'none'],
  ['tiles', 13, undefined],
] as const)(
  'BRD-10 AK7: with a long list in %s should ask for the people on its boards only if they show',
  async (_, count, people) => {
    const state = await loaded({ ...long, visited: page(boards(count)) });
    await state.loadMore();

    const calls = vi.mocked(routes.loadBoards).mock.calls;
    const chosen = calls.filter(([{ show }]) => show === 'all').map(([wanted]) => wanted.people);
    expect(chosen).toEqual([people, people]);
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
