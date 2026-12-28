import { beforeEach, expect, it, vi } from 'vitest';
import { effectScope, shallowRef } from 'vue';
import { ApiError } from '../api/request';
import * as routes from './routes';
import {
  areNotificationsOpen,
  openNotifications,
  setUnread,
  unreadNotifications,
  useUnread,
  watchUnread,
} from './unread';

vi.mock('./routes');
const server = vi.mocked(routes);

let page: EventTarget & { visibilityState: string };
let stop: (() => void) | undefined;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('document', page);
  setUnread(0);
  return () => {
    stop?.();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

it('ZUS-08 AK2: with a page open should ask at once and then every minute', async () => {
  server.loadUnread.mockResolvedValue(2);
  stop = watchUnread();

  await vi.advanceTimersByTimeAsync(120_000);

  expect(server.loadUnread).toHaveBeenCalledTimes(3);
  expect(unreadNotifications.value).toBe(2);
});

it('with the window in the background should ask only when the person returns', async () => {
  server.loadUnread.mockResolvedValue(1);
  page.visibilityState = 'hidden';
  stop = watchUnread();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(server.loadUnread).not.toHaveBeenCalled();
  page.visibilityState = 'visible';

  page.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(0);

  expect(unreadNotifications.value).toBe(1);
});

it('with no answer should keep the last number', async () => {
  setUnread(4);
  server.loadUnread.mockRejectedValue(new ApiError('offline'));
  stop = watchUnread();

  await vi.advanceTimersByTimeAsync(0);

  expect(unreadNotifications.value).toBe(4);
});

it.each([
  ['nobody', undefined],
  ['somebody else', 'jonas'],
])(
  'ZUG-03 AK1: with %s signed in afterwards should close the list and ignore a late answer',
  async (_who, next) => {
    const late = Promise.withResolvers<number>();
    server.loadUnread.mockReturnValueOnce(late.promise).mockResolvedValue(0);
    const person = shallowRef<string | undefined>('mira');
    const scope = effectScope();
    scope.run(() => {
      useUnread(() => person.value);
    });
    openNotifications();
    person.value = next;
    const isStillOpen = areNotificationsOpen.value;

    late.resolve(7);
    await vi.advanceTimersByTimeAsync(0);
    scope.stop();

    expect(isStillOpen).toBe(false);
    expect(unreadNotifications.value).toBe(0);
  },
);
