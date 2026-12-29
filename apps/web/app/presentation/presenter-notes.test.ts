import type { Id } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { signedIn, somebody } from '../session/test-support';
import { usePresenterNote } from './presenter-notes';

vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

const frame = shallowRef<Id | null>('a');
const load = vi.fn<(frame: Id) => Promise<string>>();
const save = vi.fn<(frame: Id, text: string) => Promise<void>>();
const failed = vi.fn<(error: unknown) => void>();
let scope: EffectScope;
let page: EventTarget & { visibilityState: string };

beforeEach(() => {
  vi.useFakeTimers();
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', page);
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
  const note = scope.run(() => usePresenterNote(frame, { load, save, failed }));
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
