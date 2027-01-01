import { beforeEach, expect, it, vi } from 'vitest';
import { shallowRef, watch } from 'vue';
import { useCommentLoading, type CommentLoading } from './comment-loading';

const showNotice = vi.hoisted(() => vi.fn<(notice: { text: string }) => number>());
vi.mock(import('~/notice/notices'), () => ({ showNotice }));

vi.mock(import('~/notifications/unread'), () => ({ setUnread: () => undefined }));

const load = vi.fn<() => Promise<void>>();

beforeEach(() => {
  vi.useFakeTimers();
  // The framework offers these without an import.
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('watch', watch);
  vi.stubGlobal('useProblemText', () => () => 'problem');
  load.mockReset().mockResolvedValue();
  showNotice.mockReset();
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

/** The board after both attempts to load its comments. */
async function connected(): Promise<CommentLoading> {
  const session = shallowRef({ connection: { type: 'live' as const } });
  const loading = useCommentLoading({ load, receive: () => undefined }, session);
  loading.receive({ type: 'notified', unread: 0 });
  await vi.advanceTimersByTimeAsync(2_000);
  return loading;
}

it('ZUS-07 AK4: with both attempts to load failed should say why', async () => {
  load.mockRejectedValue(new Error('unavailable'));

  const { problem } = await connected();

  expect(load).toHaveBeenCalledTimes(2);
  expect(problem.value).toBe('problem');
  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'problem' });
});

it('ZUS-07 AK4: with another attempt after a failure should load without a new connection', async () => {
  load.mockRejectedValueOnce(new Error('unavailable')).mockRejectedValueOnce(new Error('again'));
  const { problem, retry } = await connected();

  retry();
  await vi.advanceTimersByTimeAsync(0);

  expect(load).toHaveBeenCalledTimes(3);
  expect(problem.value).toBeNull();
});

it('with the comments loaded should not load them again', async () => {
  const { retry } = await connected();

  retry();

  expect(load).toHaveBeenCalledOnce();
});
