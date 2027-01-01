import type { Id } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { computed, effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { ApiError } from '../api/request';
import { signedIn, somebody } from '../session/test-support';
import { usePresenterNote } from './presenter-notes';
import { hasUnsavedNotes, wouldLoseNotes } from './unsaved-notes';

vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

const frame = shallowRef<Id | null>('a');
const load = vi.fn<(frame: Id) => Promise<string>>();
const save = vi.fn<(frame: Id, text: string) => Promise<void>>();
const failed = vi.fn<(error: unknown) => void>();
let scope: EffectScope;
/** Each test has a board of its own, because notes outlive the panel. */
let board = 0;
let page: EventTarget & { visibilityState: string };

beforeEach(() => {
  vi.useFakeTimers();
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', page);
  board += 1;
  frame.value = 'a';
  signedIn.value = somebody('mira');
  load.mockReset().mockImplementation((id) => Promise.resolve(`Notes for ${id}`));
  save.mockReset().mockResolvedValue();
  failed.mockReset();
  scope = effectScope();
  return () => {
    scope.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

async function open(): Promise<ReturnType<typeof usePresenterNote>> {
  const note = scope.run(() => usePresenterNote(String(board), frame, { load, save, failed }));
  if (note === undefined) throw new Error('The scope has ended');
  await vi.advanceTimersByTimeAsync(0);
  return note;
}

it('WRK-11 AK2: with another slide should show its notes', async () => {
  const { text } = await open();

  frame.value = 'b';
  await vi.advanceTimersByTimeAsync(0);

  expect(text.value).toBe('Notes for b');
});

it('WRK-11 AK2: with a pause in writing should save once', async () => {
  const { write } = await open();
  write('Say');
  write('Say hello');

  await vi.advanceTimersByTimeAsync(800);

  expect(save).toHaveBeenCalledExactlyOnceWith('a', 'Say hello');
});

it('WRK-11 AK2: with the slide turned while writing should save for the slide before', async () => {
  const { write } = await open();
  write('Say hello');

  frame.value = 'b';
  await nextTick();

  expect(save).toHaveBeenCalledExactlyOnceWith('a', 'Say hello');
});

it('WRK-11 AK2: with the connection lost should keep the text and try again', async () => {
  save.mockRejectedValueOnce(new Error('offline'));
  const { text, write } = await open();
  write('Say hello');
  await vi.advanceTimersByTimeAsync(800);

  await vi.advanceTimersByTimeAsync(5_000);

  expect(save).toHaveBeenCalledTimes(2);
  expect(text.value).toBe('Say hello');
  expect(failed).toHaveBeenCalledOnce();
});

/** Nobody can save notes for a slide that somebody else has deleted. */
function withoutSlide(gone: Id): void {
  save.mockImplementation((id) =>
    id === gone ? Promise.reject(new ApiError('not_found')) : Promise.resolve(),
  );
}

it('WRK-11 AK2: with a slide deleted before its notes were saved should still save those of the others', async () => {
  withoutSlide('a');
  const { write } = await open();
  write('For a slide that is gone');
  frame.value = 'b';
  await vi.advanceTimersByTimeAsync(0);
  write('Say hello');

  await vi.advanceTimersByTimeAsync(800);

  expect(save).toHaveBeenLastCalledWith('b', 'Say hello');
});

it('WRK-11 AK2: with a slide deleted before its notes were saved should offer them until it is back', async () => {
  withoutSlide('a');
  const { write, leftOver } = await open();
  const others = [{ id: 'b', name: 'Second' }];
  const offered = computed(() => leftOver(others));
  expect(offered.value).toEqual([]);
  write('For a slide that is gone');
  frame.value = 'b';
  await vi.advanceTimersByTimeAsync(0);
  expect(offered.value).toEqual(['For a slide that is gone']);

  save.mockResolvedValue();
  await vi.advanceTimersByTimeAsync(5_000);

  expect(offered.value).toEqual([]);
});

it('WRK-11 AK2: with notes waiting for a slide that is there should offer nothing', async () => {
  const { write, leftOver } = await open();

  write('Say hello');

  expect(leftOver([{ id: 'a', name: 'First' }])).toEqual([]);
});

it('WRK-11 AK2: with a slide deleted and the connection lost later should still say so', async () => {
  withoutSlide('a');
  const { write } = await open();
  write('For a slide that is gone');
  frame.value = 'b';
  await vi.advanceTimersByTimeAsync(0);
  expect(failed).not.toHaveBeenCalled();
  const offline = new Error('offline');
  save.mockRejectedValue(offline);
  write('Say hello');

  await vi.advanceTimersByTimeAsync(800);

  expect(failed).toHaveBeenCalledExactlyOnceWith(offline);
});

it('WRK-11 AK2: with an earlier answer for the same slide arriving late should keep what is written', async () => {
  const answers: ((text: string) => void)[] = [];
  load.mockImplementation(
    () =>
      new Promise((resolve) => {
        answers.push(resolve);
      }),
  );
  const { text, write } = await open();
  frame.value = 'b';
  await nextTick();
  frame.value = 'a';
  await nextTick();
  answers[2]?.('Saved');
  await vi.advanceTimersByTimeAsync(0);
  write('Say hello');

  answers[0]?.('Saved');
  await vi.advanceTimersByTimeAsync(0);

  expect(text.value).toBe('Say hello');
});

it('WRK-11 AK2: with the page hidden while writing should save at once', async () => {
  const { write } = await open();
  write('Say hello');

  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));

  expect(save).toHaveBeenCalledExactlyOnceWith('a', 'Say hello');
});

it.each([
  ['somebody else', somebody('jonas')],
  ['nobody', null],
])('ZUG-03 AK1: with %s signed in after a failure should not save again', async (_who, next) => {
  save.mockRejectedValue(new Error('offline'));
  const { write } = await open();
  write('Say hello');
  await vi.advanceTimersByTimeAsync(800);
  signedIn.value = next;

  scope.stop();
  await vi.advanceTimersByTimeAsync(60_000);

  expect(save).toHaveBeenCalledOnce();
  expect(failed).toHaveBeenCalledOnce();
});

it('WRK-11 AK2: with the panel closed after a failure should still save for the same person', async () => {
  save.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
  const { write } = await open();
  write('Say hello');
  await vi.advanceTimersByTimeAsync(800);

  scope.stop();
  await vi.advanceTimersByTimeAsync(5_000);

  expect(save).toHaveBeenCalledTimes(3);
});

/** A server that keeps whatever arrives last, and answers only when told to. */
function slowServer(): {
  readonly kept: () => string | undefined;
  readonly answer: (() => void)[];
} {
  const answer: (() => void)[] = [];
  let kept: string | undefined;
  save.mockImplementation(
    (_frame, text) =>
      new Promise((resolve) => {
        answer.push(() => {
          kept = text;
          resolve();
        });
      }),
  );
  return { kept: () => kept, answer };
}

it('WRK-11 AK2: with a slow save still on its way should send the newer text after it', async () => {
  const { answer, kept } = slowServer();
  const { write } = await open();
  write('Old');
  await vi.advanceTimersByTimeAsync(800);
  write('New');
  await vi.advanceTimersByTimeAsync(800);

  // The one sent last arrives first.
  while (answer.length > 0) {
    answer.pop()?.();
    await vi.advanceTimersByTimeAsync(0);
  }

  expect(kept()).toBe('New');
});

it('WRK-11 AK2: with the page hidden during a slow save should send at once and settle the order', async () => {
  const { answer, kept } = slowServer();
  const { write } = await open();
  write('Old');
  await vi.advanceTimersByTimeAsync(800);
  write('New');

  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));

  expect(save).toHaveBeenLastCalledWith('a', 'New');
  while (answer.length > 0) {
    answer.pop()?.();
    await vi.advanceTimersByTimeAsync(0);
  }
  expect(kept()).toBe('New');
});

/** The panel is closed and opened again. */
function reopen(): Promise<ReturnType<typeof usePresenterNote>> {
  scope.stop();
  scope = effectScope();
  return open();
}

it('WRK-11 AK2: with the panel opened again after a failure should go on with the same text', async () => {
  save.mockRejectedValue(new Error('offline'));
  const { write } = await open();
  write('Draft');

  const { text } = await reopen();

  expect(text.value).toBe('Draft');
});

it('WRK-11 AK2: with a text finished after opening the panel again should not send the earlier one after it', async () => {
  save.mockRejectedValue(new Error('offline'));
  const first = await open();
  first.write('Draft');
  const { write } = await reopen();
  save.mockResolvedValue();
  write('Final');
  await vi.advanceTimersByTimeAsync(800);

  await vi.advanceTimersByTimeAsync(60_000);

  expect(save).toHaveBeenLastCalledWith('a', 'Final');
});

it('WRK-11 AK2: with several notes waiting and the page hidden should send all at once', async () => {
  save.mockRejectedValue(new Error('offline'));
  const { write } = await open();
  write('First');
  frame.value = 'b';
  await vi.advanceTimersByTimeAsync(0);
  write('Second');
  await vi.advanceTimersByTimeAsync(800);
  save.mockReset().mockReturnValue(Promise.race([]));

  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));

  expect(save.mock.calls).toEqual([
    ['a', 'First'],
    ['b', 'Second'],
  ]);
});

it('ZUS-04 AK1: with notes the server does not have should count as unsaved until it does', async () => {
  save.mockRejectedValueOnce(new Error('offline'));
  const { write } = await open();
  expect(hasUnsavedNotes(String(board))).toBe(false);
  write('Say hello');
  await vi.advanceTimersByTimeAsync(800);
  expect(hasUnsavedNotes(String(board))).toBe(true);

  await vi.advanceTimersByTimeAsync(5_000);

  expect(hasUnsavedNotes(String(board))).toBe(false);
});

it('ZUS-04 AK1: with notes for a slide that is gone should not count as unsaved for good, but hold back a reload', async () => {
  withoutSlide('a');
  const { write } = await open();
  write('For a slide that is gone');

  await vi.advanceTimersByTimeAsync(800);

  expect(hasUnsavedNotes(String(board))).toBe(false);
  expect(wouldLoseNotes(String(board))).toBe(true);
});

it('ZUS-04 AK1: with the right to write withdrawn should say so and not count as unsaved for good', async () => {
  save.mockRejectedValue(new ApiError('forbidden'));
  const { write } = await open();
  write('Say hello');

  await vi.advanceTimersByTimeAsync(800);

  expect(failed).toHaveBeenCalledOnce();
  expect(hasUnsavedNotes(String(board))).toBe(false);
});

it('WRK-11 AK2: with the notes not loaded should try again until they are there', async () => {
  load.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
  const { text } = await open();
  expect(text.value).toBeNull();

  await vi.advanceTimersByTimeAsync(10_000);

  expect(text.value).toBe('Notes for a');
  expect(failed).toHaveBeenCalledOnce();
});

it('WRK-11 AK2: with the panel closed after a failed attempt to load should not try again', async () => {
  load.mockRejectedValue(new Error('offline'));
  await open();
  scope.stop();

  await vi.advanceTimersByTimeAsync(60_000);

  expect(load).toHaveBeenCalledOnce();
});
