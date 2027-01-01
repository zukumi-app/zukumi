import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import * as routes from '../api/routes';
import { moveBoard } from '../teams/routes';
import { usualChoice, type BoardChoice } from './choice';
import {
  answer,
  board,
  chosenIn,
  choice,
  forgetAnswers,
  garden,
  loaded,
  long,
  page,
  readyList,
  tools,
  visitedIn,
} from './test-support/board-lists';
import { useBoards } from './useBoards';

vi.mock('../api/routes');

vi.mock('../teams/routes');

beforeEach(forgetAnswers);

it('BRD-10 AK4: with somebody coming back to a later page should load the pages before as well, once', async () => {
  answer(long);
  const state = useBoards(
    () => ({}),
    () => choice,
    2,
  );

  await state.load();
  const all = chosenIn(state).boards.map(({ id }) => id);
  await state.load();

  expect(all).toEqual(['garden', 'tools', 'zoo']);
  expect(chosenIn(state).next).toBe('second');
});

it.each([
  ['the first page', 1],
  ['a later page', 3],
])(
  'BRD-10 AK4: with %s failing once should still load all pages left behind',
  async (_, failing) => {
    answer(long);
    const answered = vi.mocked(routes.loadBoards).getMockImplementation();
    const state = useBoards(
      () => ({}),
      () => ({ ...choice, show: 'own' }),
      2,
    );
    let calls = 0;
    vi.mocked(routes.loadBoards).mockImplementation((wanted, cursor) => {
      if (wanted.show !== 'favorites') calls += 1;
      if (calls === failing && wanted.show !== 'favorites') {
        return Promise.reject(new ApiError('offline'));
      }
      return answered?.(wanted, cursor) ?? Promise.resolve(page([]));
    });
    await state.load();

    await (failing === 1 ? state.load() : state.refresh());

    expect(chosenIn(state).boards.map(({ id }) => id)).toEqual(['garden', 'tools', 'zoo']);
  },
);

it('BRD-10 AK4: with another choice after a failed return should not add pages to it on a refresh', async () => {
  answer(long);
  const answered = vi.mocked(routes.loadBoards).getMockImplementation();
  vi.mocked(routes.loadBoards).mockImplementation((wanted, cursor) =>
    cursor === 'second'
      ? Promise.reject(new ApiError('offline'))
      : (answered?.(wanted, cursor) ?? Promise.resolve(page([]))),
  );
  const state = useBoards(
    () => ({}),
    () => choice,
    2,
  );
  await state.load();
  await state.loadChosen();
  answer(long);

  await state.refresh();

  expect(chosenIn(state).boards.map(({ id }) => id)).toEqual(['garden', 'tools']);
});

it('BRD-10 AK4: with more asked for while the pages left behind still load should ask for each once', async () => {
  const pages = { second: page([board('zoo')], 'third') };
  answer({ visited: page([garden, tools], 'second'), favorites: [garden], chosen: pages });
  const answered = vi.mocked(routes.loadBoards).getMockImplementation();
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  vi.mocked(routes.loadBoards).mockImplementation(async (wanted, cursor) => {
    if (cursor === 'second') await held;
    return answered?.(wanted, cursor) ?? page([]);
  });
  const state = useBoards(
    () => ({}),
    () => usualChoice,
    2,
  );
  const loading = state.load();
  await vi.waitFor(() => {
    expect(chosenIn(state).boards).toEqual([garden, tools]);
  });

  const more = state.loadMore();
  letGo(undefined);
  await Promise.all([loading, more]);

  const cursors = vi.mocked(routes.loadBoards).mock.calls.map(([, cursor]) => cursor);
  expect(cursors.filter((cursor) => cursor === 'second')).toHaveLength(1);
  expect(chosenIn(state)).toEqual({
    state: 'ready',
    boards: [garden, tools, board('zoo')],
    next: 'third',
  });
});

it('BRD-10 AK4: with the connection gone while the pages left behind still load should let the person go on', async () => {
  const pages = { second: page([board('zoo')]) };
  answer({ visited: page([garden, tools], 'second'), favorites: [garden], chosen: pages });
  const answered = vi.mocked(routes.loadBoards).getMockImplementation();
  vi.mocked(routes.loadBoards).mockImplementation((wanted, cursor) =>
    cursor === 'second'
      ? Promise.withResolvers<never>().promise
      : (answered?.(wanted, cursor) ?? Promise.resolve(page([]))),
  );
  const state = useBoards(
    () => ({}),
    () => usualChoice,
    2,
  );
  void state.load();
  await vi.waitFor(() => {
    expect(chosenIn(state).isGrowing).toBe(true);
  });
  vi.mocked(routes.loadBoards).mockRejectedValue(new ApiError('offline'));
  vi.mocked(moveBoard).mockRejectedValue(new ApiError('offline'));

  await state.moveAll([tools], { type: 'personal' });

  await vi.waitFor(() => {
    expect(chosenIn(state).isGrowing).toBe(false);
  });
  answer({ visited: page([garden, tools], 'second'), chosen: pages });
  await state.loadMore();
  expect(chosenIn(state).boards).toEqual([garden, tools, board('zoo')]);
});

it('BRD-10 AK4: with another choice failing during a refresh should go on offering another try', async () => {
  const state = await loaded(long);
  const answered = vi.mocked(routes.loadBoards).getMockImplementation();
  const { promise: held, resolve: letGo } = Promise.withResolvers<undefined>();
  const favorites = vi.fn(() => held.then(() => page([garden])));
  vi.mocked(routes.loadBoards).mockImplementation((wanted, cursor) =>
    wanted.show === 'favorites'
      ? favorites()
      : (answered?.(wanted, cursor) ?? Promise.resolve(page([]))),
  );
  const refreshing = state.refresh();
  await vi.waitFor(() => {
    expect(favorites).toHaveBeenCalledOnce();
  });
  vi.mocked(routes.loadBoards).mockRejectedValue(new ApiError('offline'));
  await state.loadChosen();

  letGo(undefined);
  await refreshing;

  expect(readyList(state).chosen.state).toBe('failed');
});

it.each([
  ['another choice', 'loadChosen'],
  ['the whole list', 'load'],
] as const)(
  'BRD-10 AK4: with the connection gone while %s still loads should offer another try',
  async (_, reload) => {
    const state = await loaded();
    vi.mocked(routes.loadBoards).mockReturnValueOnce(Promise.withResolvers<never>().promise);
    void state[reload]();
    vi.mocked(routes.loadBoards).mockRejectedValue(new ApiError('offline'));
    vi.mocked(moveBoard).mockRejectedValue(new ApiError('offline'));

    await state.moveAll([tools], { type: 'personal' });

    await vi.waitFor(() => {
      const { value } = state.list;
      expect(value.state === 'ready' ? value.chosen.state : value.state).toBe('failed');
    });
    answer({ visited: page([garden, tools]), chosen: { '': page([garden]) } });
    await state.refresh();
    expect(chosenIn(state).boards).toEqual([garden]);
  },
);

it('BRD-10 AK4: with nothing chosen and three pages left behind should ask for each of them once', async () => {
  const pages = { second: page([board('yard')], 'third'), third: page([board('zoo')]) };
  answer({ visited: page([garden, tools], 'second'), favorites: [garden], chosen: pages });
  const state = useBoards(
    () => ({}),
    () => usualChoice,
    3,
  );

  await state.load();

  const asked = vi.mocked(routes.loadBoards).mock.calls;
  const cursors = asked.filter(([{ show }]) => show !== 'favorites').map(([, cursor]) => cursor);
  expect(cursors).toEqual([null, 'second', 'third']);
  expect(chosenIn(state).boards.map(({ id }) => id)).toEqual(['garden', 'tools', 'yard', 'zoo']);
});

it('BRD-01 AK3: with a return to all boards should no longer offer one that is gone meanwhile', async () => {
  let chosen: BoardChoice = { ...usualChoice, show: 'favorites' };
  const state = await loaded({ visited: page([tools, garden]) }, () => chosen);
  vi.mocked(routes.loadBoards).mockResolvedValue(page([garden]));

  chosen = usualChoice;
  await state.loadChosen();

  expect(visitedIn(state)).toEqual([garden]);
});

it('BRD-01 AK5: with only favourites chosen in a long list should ask for them once', async () => {
  const state = await loaded(long, () => ({ ...choice, show: 'favorites' }));

  expect(routes.loadBoards).toHaveBeenCalledTimes(2);
  expect(readyList(state).favorites).toEqual([garden]);
});
