import { beforeEach, expect, it, vi } from 'vitest';
import { beforeSessionEnds, endOfSession, signInBeside } from './renew';
import { tellSignedIn } from './signed-in-beside';

const now = Date.parse('2026-12-23T12:00:00Z');

beforeEach(() => {
  vi.useFakeTimers();
  return () => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  };
});

it('ZUG-03 AK1: with a session ending in an hour should warn ten minutes before', () => {
  const warn = vi.fn<() => void>();
  beforeSessionEnds('2026-12-23T13:00:00Z', now, warn);

  vi.advanceTimersByTime(50 * 60_000 - 1);
  expect(warn).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);

  expect(warn).toHaveBeenCalledTimes(1);
});

it('ZUG-03 AK1: with the board left should not warn', () => {
  const warn = vi.fn<() => void>();
  const stop = beforeSessionEnds('2026-12-23T12:20:00Z', now, warn);

  stop();
  vi.advanceTimersByTime(60 * 60_000);

  expect(warn).not.toHaveBeenCalled();
});

it('ZUG-03 AK1: with a session that lasts longer than a timer can wait should not warn at once', () => {
  const warn = vi.fn<() => void>();
  const stop = beforeSessionEnds('2027-12-23T12:00:00Z', now, warn);

  vi.advanceTimersByTime(60_000);

  expect(warn).not.toHaveBeenCalled();
  expect(stop).not.toThrow();
});

it.each([
  ['de', '14:35'],
  ['en-GB', '14:35'],
  ['en-US', '2:35 PM'],
])(
  'ZUG-03 AK1: with the formats of %s should name the end of the session as "%s"',
  (formats, expected) => {
    // Without a time zone, so that it means the same time of day everywhere.
    const time = endOfSession('2026-12-26T14:35:00', formats);

    // Some versions put a narrow space in between.
    expect(time.replace(/\s/u, ' ')).toBe(expected);
  },
);

/** Some browsers refuse this along with everything that is kept. */
function refuseChannels(): void {
  function forbid(): never {
    throw new DOMException('Forbidden', 'SecurityError');
  }
  vi.stubGlobal('BroadcastChannel', forbid);
}

function openWindow(other: { closed: boolean } | null) {
  const open = vi.fn(() => other);
  vi.stubGlobal('open', open);
  return open;
}

it('ZUG-03 AK1: with another sign-in needed should open it beside the page', () => {
  const open = openWindow({ closed: false });

  signInBeside(vi.fn<() => void>())();

  expect(open).toHaveBeenCalledExactlyOnceWith(
    '/sign-in?returnTo=/signed-in',
    '_blank',
    expect.any(String),
  );
});

it('ZUG-03 AK2: with no messages between windows and the second one closed should call back once', () => {
  const other = { closed: false };
  refuseChannels();
  openWindow(other);
  const back = vi.fn<() => void>();
  signInBeside(back);
  vi.advanceTimersByTime(60_000);
  const whileOpen = back.mock.calls.length;

  other.closed = true;
  vi.advanceTimersByTime(60_000);

  expect(whileOpen).toBe(0);
  expect(back).toHaveBeenCalledOnce();
});

it('ZUG-03 AK2: with the page left before the second window closes should not call back', () => {
  const other = { closed: false };
  refuseChannels();
  openWindow(other);
  const back = vi.fn<() => void>();
  const stop = signInBeside(back);

  stop();
  other.closed = true;
  vi.advanceTimersByTime(60_000);

  expect(back).not.toHaveBeenCalled();
});

it('ZUG-03 AK1: with a browser that opens no second window should wait for nothing', () => {
  openWindow(null);
  const back = vi.fn<() => void>();

  signInBeside(back);
  vi.advanceTimersByTime(60_000);

  expect(back).not.toHaveBeenCalled();
});

it('ZUG-03 AK2: with a window that seems closed at the provider should wait until somebody has signed in', async () => {
  vi.useRealTimers();
  openWindow({ closed: true });
  const back = vi.fn<() => void>();
  const stop = signInBeside(back);
  const before = back.mock.calls.length;

  tellSignedIn();
  await vi.waitUntil(() => back.mock.calls.length > 0);
  stop();

  expect(before).toBe(0);
  expect(back).toHaveBeenCalledOnce();
});
