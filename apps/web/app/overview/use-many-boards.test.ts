import type { BoardSummary } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import { ApiError } from '../api/request';
import { dismissNotice, notices } from '../notice/notices';
import type { Boards } from './board-list';
import type { Outcome, Tell } from './each-board';
import { signedIn, somebody } from '../session/test-support';
import { useManyBoards } from './use-many-boards';
import { usePicked, type PickedBoards } from './use-picked';

vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('../session/test-support');
  return { currentMe };
});

function board(id: string, right: BoardSummary['right'] = 'full'): BoardSummary {
  return {
    id,
    name: id,
    place: { type: 'personal', owner: { id: 'mira', name: 'Mira', color: 'ocean', label: null } },
    right,
    isVisit: false,
    exportRight: 'view',
    isFavorite: false,
    isUntouched: false,
    visitedAt: null,
    present: [],
  };
}

const [tools, garden] = [board('tools'), board('garden')];
const everything: Outcome = { left: [], reason: null };
const state = {
  moveAll: vi.fn<(boards: Boards) => Promise<Outcome>>(),
  trashAll: vi.fn<(boards: Boards, tell?: Tell) => Promise<Outcome>>(),
  restoreAll: vi.fn<(boards: Boards) => Promise<Outcome>>(),
};
const shown = shallowRef<Boards>([]);
const onGone = vi.fn<() => void>();

function pick(...boards: BoardSummary[]): PickedBoards {
  const picked = usePicked(() => shown.value);
  picked.start();
  for (const each of boards) picked.toggle(each);
  return picked;
}

const said = (): string[] => notices.value.map(({ text }) => text);

beforeEach(() => {
  vi.resetAllMocks();
  signedIn.value = somebody('mira');
  shown.value = [];
  const body = {};
  vi.stubGlobal('document', { body, activeElement: body });
  vi.stubGlobal('useProblemText', () => (error: ApiError) => `problem.${error.code}`);
  vi.stubGlobal(
    'useText',
    () =>
      (key: string, values: Record<string, unknown> = {}) =>
        [key, ...Object.values(values)].join(' '),
  );
  return () => {
    for (const { id } of notices.value) dismissNotice(id);
    vi.unstubAllGlobals();
  };
});

it('BRD-04 AK4: with a second click while boards go to the trash should not send them again', async () => {
  const { promise, resolve } = Promise.withResolvers<Outcome>();
  state.trashAll.mockReturnValue(promise);
  const picked = pick(tools, garden);
  const many = useManyBoards(state, onGone);
  const first = many.trashAll(picked);

  await many.trashAll(picked);
  resolve(everything);
  await first;

  expect(state.trashAll).toHaveBeenCalledOnce();
  expect(said()).toEqual(['overview.trashedAll 2']);
  expect(picked.isPicking.value).toBe(false);
  expect(onGone).toHaveBeenCalledOnce();
});

it('BRD-04 AK4: with boards on their way should tell how many had their turn', async () => {
  const seen: unknown[] = [];
  const picked = pick(tools, garden);
  state.trashAll.mockImplementation((_boards, tell) => {
    seen.push(picked.progress.value);
    tell?.(1);
    seen.push(picked.progress.value);
    return Promise.resolve(everything);
  });

  await useManyBoards(state, onGone).trashAll(picked);

  expect(seen).toEqual([
    { done: 0, all: 2 },
    { done: 1, all: 2 },
  ]);
  expect(picked.progress.value).toBeNull();
});

it('BRD-04 AK5: with the connection gone should say why and keep the rest picked', async () => {
  state.moveAll.mockResolvedValue({ left: [garden], reason: new ApiError('offline') });
  const picked = pick(tools, garden);

  await useManyBoards(state, onGone).moveAll(picked, [tools, garden], { type: 'personal' });

  expect(said()).toEqual(['overview.movedUntil 1 2 problem.offline']);
  expect(picked.boards.value).toEqual([garden]);
});

it('BRD-04 AK5: with a board the person may not trash should leave it out and keep it picked', async () => {
  state.trashAll.mockResolvedValue(everything);
  const foreign = board('foreign', 'edit');
  const picked = pick(tools, foreign);

  await useManyBoards(state, onGone).trashAll(picked);

  expect(state.trashAll.mock.calls[0]?.[0]).toEqual([tools]);
  expect(said()).toEqual(['overview.trashedSome 1 2']);
  expect(picked.boards.value).toEqual([foreign]);
});

it('BRD-04 AK5: with the list loaded anew meanwhile should pick only the rest, as it is now', async () => {
  const picked = pick(tools, garden);
  const changed = board('garden', 'view');
  state.moveAll.mockImplementation((boards) => {
    shown.value = [{ ...tools }, changed];
    return Promise.resolve({ left: boards.filter(({ id }) => id === garden.id), reason: null });
  });

  await useManyBoards(state, onGone).moveAll(picked, [tools, garden], { type: 'personal' });

  expect(picked.boards.value).toEqual([changed]);
});

it('BRD-04 AK4: with the trash undone should say that the boards come back', async () => {
  state.trashAll.mockResolvedValue(everything);
  const { promise, resolve } = Promise.withResolvers<Outcome>();
  state.restoreAll.mockReturnValue(promise);
  await useManyBoards(state, onGone).trashAll(pick(tools, garden));

  notices.value[0]?.action?.run();
  const during = said();
  resolve(everything);

  await vi.waitFor(() => {
    expect(said()).not.toContain('overview.restoring 2');
  });
  expect(during).toContain('overview.restoring 2');
  expect(state.restoreAll).toHaveBeenCalledExactlyOnceWith([tools, garden]);
});

it('BRD-04: with the focus elsewhere at the end should leave it there', async () => {
  state.trashAll.mockResolvedValue(everything);
  vi.stubGlobal('document', { body: {}, activeElement: {} });

  await useManyBoards(state, onGone).trashAll(pick(tools));

  expect(onGone).not.toHaveBeenCalled();
});

it('BRD-04: with somebody else signed in meanwhile should tell them nothing', async () => {
  const { promise, resolve } = Promise.withResolvers<Outcome>();
  state.trashAll.mockReturnValue(promise);
  const trashing = useManyBoards(state, onGone).trashAll(pick(tools));
  signedIn.value = somebody('aylin');

  resolve(everything);
  await trashing;

  expect(said()).toEqual([]);
});
