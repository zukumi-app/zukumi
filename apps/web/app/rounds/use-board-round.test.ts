import type { RoundInfo, WorkshopState, RoundSettings } from '@zukumi/model/service';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, shallowRef, watch, type Ref } from 'vue';
import { announcement } from '../announce/announcer';
import { mountSetup } from '../board/test-support';
import { dismissNotices, notices } from '../notice/notices';
import { ServerClock } from '../workshop/server-clock';
import { workshopState } from '../workshop/test-support';
import type { StoredHiddenNote } from './hidden-storage';
import * as routes from './routes';
import { openRound } from './test-support';
import { useBoardRound } from './use-board-round';

vi.mock('./routes');

const board = 'board';
const roundSettings: RoundSettings = {
  center: { x: 0, y: 0 },
  area: { type: 'board' },
  durationMs: null,
  names: 'shown',
  others: 'sheets',
  look: null,
};
const answer = workshopState({ version: 9 });
let state: Ref<WorkshopState | null>;
let received: WorkshopState[];
let said: string[];
let opened: ReturnType<typeof mountSetup<ReturnType<typeof useBoardRound>>>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  for (const [name, use] of Object.entries({
    computed,
    shallowRef,
    watch,
    useText: () => (key: string) => key,
    useProblemText: () => () => 'problem',
  })) {
    vi.stubGlobal(name, use);
  }
  state = shallowRef<WorkshopState | null>(null);
  received = [];
  said = [];
  const workshop = {
    state,
    clock: new ServerClock(),
    receive: (next: WorkshopState) => received.push(next),
  };
  opened = mountSetup(() => useBoardRound(board, workshop));
  const stop = watch(announcement, (text) => said.push(text.replace('\u200B', '')), {
    flush: 'sync',
  });
  return () => {
    stop();
    opened.unmount();
    dismissNotices();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

const later = (milliseconds: number) => new Date(Date.now() + milliseconds).toISOString();

async function show(round: RoundInfo | null): Promise<void> {
  state.value = workshopState({ round });
  await vi.advanceTimersByTimeAsync(0);
}

function lateNote(addedAs: string | null, id = 'note'): StoredHiddenNote {
  return {
    draft: {
      ...{ round: 'round', id, version: 1, place: { x: 0, y: 0 } },
      look: { format: 'normal', scale: 1, color: 'straw' },
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
    },
    ...{ wasSaved: false, names: 'shown', createdAt: 0, addedAs },
  };
}

it('BAR-05 AK3: with a round from its announcement to its end should say each step once', async () => {
  const round = openRound({ startsAt: later(5_000), endsAt: later(10_000) });
  await show(round);
  await vi.advanceTimersByTimeAsync(15_000);

  await show({ ...round, shownAt: later(0) });

  expect(said).toEqual([
    'rounds.said.announced',
    'rounds.said.running',
    'rounds.said.countdown',
    'rounds.said.over',
  ]);
});

it('BAR-05 AK3: with the board opened in the middle of a round should not say that it begins', async () => {
  await show(openRound());

  expect(said).toEqual([]);
});

it('WRK-06 AK5: with the notes shown should remember the round until another one begins', async () => {
  const round = openRound({ endsAt: later(-5_000) });
  await show(round);
  await show({ ...round, shownAt: later(0) });
  const remembered = opened.result.ended.value?.id;

  await show({ ...openRound(), id: 'next' });

  expect(remembered).toBe(round.id);
  expect(opened.result.ended.value).toBeNull();
});

it('WRK-04 AK9: with another round should forget who was done in the last one', async () => {
  const { progress, isDone, receive } = opened.result;
  await show(openRound());
  receive({ type: 'round_progress', round: 'round', notes: [], done: 1, total: 2 });
  receive({ type: 'own_hidden_notes', round: 'round', notes: [], isDone: true });
  const before = [progress.value?.done, isDone.value];

  await show({ ...openRound(), id: 'next' });

  expect(before).toEqual([1, true]);
  expect([progress.value, isDone.value]).toEqual([null, false]);
});

it('WRK-04 AK9: with somebody done should tell the server and show it', async () => {
  const round = openRound();
  await show(round);

  opened.result.tellDone(true);
  await vi.advanceTimersByTimeAsync(0);

  expect(routes.tellDone).toHaveBeenCalledExactlyOnceWith(board, round.id, true);
  expect(opened.result.isDone.value).toBe(true);
});

it('WRK-04 AK9: with the server refusing it should say so and not show anybody as done', async () => {
  vi.mocked(routes.tellDone).mockRejectedValue(new Error('refused'));
  await show(openRound());

  opened.result.tellDone(true);
  await vi.advanceTimersByTimeAsync(0);

  expect(opened.result.isDone.value).toBe(false);
  expect(notices.value).toMatchObject([{ text: 'problem' }]);
});

it('WRK-06 AK2: with the countdown stopped should take over what the server answers', async () => {
  vi.mocked(routes.continueRound).mockResolvedValue(answer);
  const round = openRound();
  await show(round);

  opened.result.goOn();
  await vi.advanceTimersByTimeAsync(0);

  expect(routes.continueRound).toHaveBeenCalledExactlyOnceWith(board, round.id);
  expect(received).toEqual([answer]);
});

it('with no round running should neither stop a countdown nor report anybody as done', async () => {
  opened.result.goOn();
  opened.result.tellDone(true);
  await vi.advanceTimersByTimeAsync(0);

  expect(routes.continueRound).not.toHaveBeenCalled();
  expect(routes.tellDone).not.toHaveBeenCalled();
});

it('WRK-04 AK16: with Incognito started and turned off should take over both answers', async () => {
  vi.mocked(routes.startRound).mockResolvedValue(answer);
  vi.mocked(routes.turnOffIncognito).mockResolvedValue(answer);

  await opened.result.start(roundSettings);
  opened.result.turnOff('round');
  await vi.advanceTimersByTimeAsync(0);

  expect(routes.turnOffIncognito).toHaveBeenCalledExactlyOnceWith(board, 'round');
  expect(received).toEqual([answer, answer]);
});

it('WRK-06 AK2: with a late note added again should keep its id, so that it appears once', async () => {
  vi.mocked(routes.addLateNote).mockResolvedValue('added');
  const answers = [
    await opened.result.addLate(lateNote('kept')),
    await opened.result.addLate(lateNote(null)),
  ];

  const [again, first] = vi.mocked(routes.addLateNote).mock.calls.map(([, id]) => id);
  expect(answers).toEqual(['added', 'added']);
  expect(again).toBe('kept');
  expect(first).toMatch(/^[\da-f-]{36}$/);
});

it('WRK-05 AK3: with the time for late notes over should say that only the text is left', async () => {
  vi.mocked(routes.addLateNote).mockResolvedValue('too_late');

  const outcome = await opened.result.addLate(lateNote(null));

  expect(outcome).toBe('too_late');
  expect(said).toEqual(['saving.cause.too_late']);
  expect(notices.value).toEqual([]);
});

it('with a late note that could not be sent should say so and keep it for another try', async () => {
  vi.mocked(routes.addLateNote).mockRejectedValue(new Error('offline'));

  const outcome = await opened.result.addLate(lateNote(null));

  expect(outcome).toBe('failed');
  expect(notices.value).toMatchObject([{ text: 'problem' }]);
});

it('WRK-06 AK2: with two late notes added at once should send both', async () => {
  vi.mocked(routes.addLateNote).mockResolvedValue('added');
  const other = lateNote('second', 'other');

  const answers = await Promise.all([
    opened.result.addLate(lateNote('first')),
    opened.result.addLate(other),
  ]);

  expect(answers).toEqual(['added', 'added']);
  expect(vi.mocked(routes.addLateNote).mock.calls.map(([, id]) => id)).toEqual(['first', 'second']);
});

it('WRK-06 AK2: with one late note added twice at once should send it once', async () => {
  vi.mocked(routes.addLateNote).mockResolvedValue('added');

  await Promise.all([
    opened.result.addLate(lateNote('kept')),
    opened.result.addLate(lateNote('kept')),
  ]);

  expect(routes.addLateNote).toHaveBeenCalledOnce();
});

it('WRK-04 AK9: with the next round begun before the answer should not show the person as done in it', async () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  vi.mocked(routes.tellDone).mockReturnValue(promise);
  await show(openRound());
  opened.result.tellDone(true);
  await show({ ...openRound(), id: 'next' });

  resolve(undefined);
  await vi.advanceTimersByTimeAsync(0);

  expect(opened.result.isDone.value).toBe(false);
});
