import { beforeEach, expect, it, vi } from 'vitest';
import { mountSetup } from '../board/test-support';
import { dismissNotice, notices } from './notices';
import { useSavingNotice } from './use-saving-notice';

vi.mock(import('../session/same-person'), () => ({ rememberPerson: () => () => true }));

const shown = (): string[] => notices.value.map(({ text }) => text);

beforeEach(() => {
  vi.useFakeTimers();
  return () => {
    for (const { id } of notices.value) dismissNotice(id);
    vi.useRealTimers();
  };
});

it('with a choice still waiting when the dialog closes should say so until it is saved', async () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  const choices = { isWaiting: () => true, settled: () => promise };
  const { unmount } = mountSetup(() => {
    useSavingNotice(choices, 'Saving');
  });
  unmount();
  await vi.advanceTimersByTimeAsync(400);
  const meanwhile = shown();

  resolve(undefined);
  await vi.advanceTimersByTimeAsync(0);

  expect([meanwhile, shown()]).toEqual([['Saving'], []]);
});

it('with everything saved when the dialog closes should say nothing', async () => {
  const choices = { isWaiting: () => false, settled: () => Promise.resolve() };
  const { unmount } = mountSetup(() => {
    useSavingNotice(choices, 'Saving');
  });

  unmount();
  await vi.advanceTimersByTimeAsync(400);

  expect(shown()).toEqual([]);
});
