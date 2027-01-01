import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { findBoard } from '../api/routes';
import { dismissNotices, notices } from '../notice/notices';
import { signedIn, somebody, boardDetailsOf } from '../session/test-support';
import { useCutOff } from './cut-off';
import { expireKeptWork } from './kept-work';
import type { ConnectionState } from './live-connection';
import { useExpiry } from './use-expiry';

vi.mock(import('../session/session'), async () => {
  const { signedIn: currentMe } = await import('../session/test-support');
  return { currentMe };
});
vi.mock('./kept-work');
vi.mock('../api/routes');

const navigateTo = vi.fn();
const start = Date.UTC(2026, 11, 25);
let scope: EffectScope;
let path: string;

beforeEach(() => {
  vi.useFakeTimers({ now: start });
  path = '/';
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('navigateTo', navigateTo);
  vi.stubGlobal('useRouter', () => ({
    currentRoute: shallowRef({
      get path() {
        return path;
      },
    }),
  }));
  vi.mocked(expireKeptWork).mockResolvedValue([]);
  vi.mocked(findBoard).mockResolvedValue(boardDetailsOf());
  signedIn.value = somebody('mira');
  scope = effectScope();
});

afterEach(() => {
  scope.stop();
  dismissNotices();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.useRealTimers();
});

async function open(): Promise<void> {
  scope.run(useExpiry);
  await vi.advanceTimersByTimeAsync(10_000);
  await vi.dynamicImportSettled();
  await nextTick();
}

it('Q-08: with the page just opened should leave it in peace before it looks for old work', async () => {
  scope.run(useExpiry);
  await vi.advanceTimersByTimeAsync(9_999);
  expect(expireKeptWork).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);
  await vi.dynamicImportSettled();

  expect(expireKeptWork).toHaveBeenCalledExactlyOnceWith('mira', start + 10_000);
});

it('ZUS-06 AK1: with the board cut off should wait for the connection before it loads anything', async () => {
  const connection = shallowRef<ConnectionState['type']>('waiting');
  scope.run(() => {
    useCutOff(() => connection.value);
  });
  await open();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(expireKeptWork).not.toHaveBeenCalled();

  connection.value = 'live';
  await nextTick();
  await vi.dynamicImportSettled();

  expect(expireKeptWork).toHaveBeenCalledOnce();
});

it('ZUS-06 AK1: with the board left while it was cut off should wait no longer', async () => {
  const board = effectScope();
  board.run(() => {
    useCutOff(() => 'waiting');
  });
  await open();
  expect(expireKeptWork).not.toHaveBeenCalled();

  board.stop();
  await nextTick();
  await vi.dynamicImportSettled();

  expect(expireKeptWork).toHaveBeenCalledOnce();
});

it('ZUG-03: with nobody signed in should touch nothing', async () => {
  signedIn.value = null;

  await open();

  expect(expireKeptWork).not.toHaveBeenCalled();
});

it('ZUS-05: with own old work on a board should offer to open it', async () => {
  vi.mocked(expireKeptWork).mockResolvedValue(['old']);

  await open();

  expect(notices.value).toEqual([expect.objectContaining({ text: 'waiting.long', stays: true })]);
  notices.value[0]?.action?.run();
  expect(navigateTo).toHaveBeenCalledExactlyOnceWith('/boards/old');
});

it('ZUS-05: with that board open already should say nothing, because it offers the work itself', async () => {
  path = '/boards/old';
  vi.mocked(expireKeptWork).mockResolvedValue(['old']);

  await open();

  expect(notices.value).toEqual([]);
});

it('ZUS-05: with a board out of reach should offer the next one', async () => {
  vi.mocked(expireKeptWork).mockResolvedValue(['gone', 'old']);
  vi.mocked(findBoard).mockRejectedValueOnce(new Error('not found'));

  await open();
  notices.value[0]?.action?.run();

  expect(navigateTo).toHaveBeenCalledExactlyOnceWith('/boards/old');
});

it('ZUG-03: with somebody else signed in meanwhile should not name the work of the former person', async () => {
  vi.mocked(expireKeptWork).mockImplementation(() => {
    signedIn.value = somebody('aylin');
    return Promise.resolve(['old']);
  });

  await open();

  expect(notices.value).toEqual([]);
});

it('ZUS-05: with a browser that cannot look should say nothing, because the next start tries again', async () => {
  vi.mocked(expireKeptWork).mockRejectedValue(new Error('The disk is full'));

  await open();

  expect(expireKeptWork).toHaveBeenCalledOnce();
  expect(notices.value).toEqual([]);
});
