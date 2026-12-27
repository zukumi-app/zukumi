import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue';
import { findBoard } from '../api/routes';
import { dismissNotices, notices } from '../notice/notices';
import { currentMe } from '../session/session';
import { expireKeptWork } from './kept-work';
import { useExpiry } from './use-expiry';

vi.mock('../session/session', async () => {
  const { shallowRef: ref } = await import('vue');
  return { currentMe: ref(null) };
});
vi.mock('./kept-work');
vi.mock('../api/routes');

const signedIn = currentMe as unknown as { value: { person: { id: string } } | null };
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
  vi.mocked(findBoard).mockResolvedValue({} as never);
  signedIn.value = { person: { id: 'mira' } };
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
    signedIn.value = { person: { id: 'aylin' } };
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
