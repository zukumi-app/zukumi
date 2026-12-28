import { beforeEach, expect, it, vi } from 'vitest';
import type { Notification, NotificationPage } from '@zukumi/model/service';
import { ApiError } from '../api/request';
import { answerRequest } from '../access/routes';
import * as routes from './routes';
import { unreadNotifications } from './unread';
import { useNotifications, type Notifications } from './use-notifications';

vi.mock('./routes');
vi.mock('../access/routes');
const server = vi.mocked(routes);

function notification(id: string, changes: Partial<Notification> = {}): Notification {
  return {
    id,
    kind: 'mention',
    at: '2026-12-23T12:00:00.000Z',
    isRead: false,
    board: { id: 'board', name: 'Tool wall' },
    target: { thread: 'thread' },
    by: null,
    ...changes,
  };
}

const page = (items: Notification[], more: Partial<NotificationPage> = {}): NotificationPage => ({
  items,
  next: null,
  unread: items.length,
  ...more,
});

beforeEach(() => {
  vi.resetAllMocks();
});

it('ZUS-08 AK2: with more than one page should add the next one and repeat nothing', async () => {
  server.loadNotifications
    .mockResolvedValueOnce(page([notification('a'), notification('b')], { next: 'cursor' }))
    .mockResolvedValueOnce(page([notification('b'), notification('c')]));
  const { items, hasMore, loadMore } = useNotifications();
  await loadMore();

  await loadMore();

  expect(server.loadNotifications).toHaveBeenLastCalledWith('cursor');
  expect(items.value?.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
  expect(hasMore.value).toBe(false);
});

it('ZUS-08 AK2: with one opened should mark only this one as read', async () => {
  server.loadNotifications.mockResolvedValue(page([notification('a'), notification('b')]));
  server.markAsRead.mockResolvedValue(1);
  const { items, loadMore, markAsRead } = useNotifications();
  await loadMore();

  await markAsRead('b');

  expect(server.markAsRead).toHaveBeenCalledExactlyOnceWith({ ids: ['b'] });
  expect(items.value?.map(({ isRead }) => isRead)).toEqual([false, true]);
  expect(unreadNotifications.value).toBe(1);
});

it('with one that is read already should not ask the server again', async () => {
  server.loadNotifications.mockResolvedValue(page([notification('a', { isRead: true })]));
  const { loadMore, markAsRead } = useNotifications();
  await loadMore();

  await markAsRead('a');

  expect(server.markAsRead).not.toHaveBeenCalled();
});

it('with all marked as read should leave out what has arrived since', async () => {
  const newest = '2026-12-23T13:00:00.000Z';
  server.loadNotifications.mockResolvedValue(
    page([notification('a', { at: newest }), notification('b')]),
  );
  server.markAsRead.mockResolvedValue(0);
  const { items, loadMore, markAllAsRead } = useNotifications();
  await loadMore();

  await markAllAsRead();

  expect(server.markAsRead).toHaveBeenCalledExactlyOnceWith({ until: newest });
  expect(items.value?.every(({ isRead }) => isRead)).toBe(true);
});

it.each([
  ['one', ({ markAsRead }: Notifications) => markAsRead('a'), [true, false, true]],
  ['all', ({ markAllAsRead }: Notifications) => markAllAsRead(), [true, true, true]],
] as const)(
  'ZUS-08 AK2: with %s marked as read should show it at once and take back only that if it fails',
  async (_case, mark, expected) => {
    const read = notification('c', { isRead: true });
    server.loadNotifications.mockResolvedValue(page([notification('a'), notification('b'), read]));
    const answer = Promise.withResolvers<number>();
    server.markAsRead.mockReturnValue(answer.promise);
    const notifications = useNotifications();
    await notifications.loadMore();
    const shown = () => notifications.items.value?.map(({ isRead }) => isRead);

    const marking = mark(notifications);
    const atOnce = shown();
    answer.reject(new ApiError('offline'));

    await expect(marking).rejects.toThrow('offline');
    expect(atOnce).toEqual(expected);
    expect(shown()).toEqual([false, false, true]);
  },
);

it('ZUG-13 AK2: with a request answered should not wait until it counts as read', async () => {
  const asked = notification('a', { kind: 'access_requested', request: 'request' });
  server.loadNotifications.mockResolvedValue(page([asked]));
  server.markAsRead.mockReturnValue(Promise.withResolvers<never>().promise);
  const { loadMore, answer } = useNotifications();
  await loadMore();

  expect(await answer(asked, 'view')).toBe(true);
});

it.each([
  ['allowed', 'view'],
  ['declined', null],
] as const)(
  'ZUG-13 AK2: with a request %s should send the answer, offer it no more and count it as read',
  async (_case, right) => {
    const asked = notification('a', { kind: 'access_requested', request: 'request' });
    server.loadNotifications.mockResolvedValue(page([asked, notification('b')]));
    server.markAsRead.mockResolvedValue(1);
    const { items, loadMore, answer } = useNotifications();
    await loadMore();

    const isAnswered = await answer(asked, right);

    expect(isAnswered).toBe(true);
    expect(answerRequest).toHaveBeenCalledExactlyOnceWith('request', right);
    expect(items.value).toEqual([
      notification('a', { kind: 'access_requested', isRead: true }),
      notification('b'),
    ]);
  },
);

it('ZUG-13 AK2: with a request somebody else has answered should say so and offer it no more', async () => {
  const asked = notification('a', { kind: 'access_requested', request: 'request' });
  server.loadNotifications.mockResolvedValue(page([asked]));
  server.markAsRead.mockResolvedValue(0);
  vi.mocked(answerRequest).mockRejectedValue(new ApiError('not_found', null));
  const { items, loadMore, answer } = useNotifications();
  await loadMore();

  const isAnswered = await answer(asked, 'view');

  expect(isAnswered).toBe(false);
  expect(items.value?.[0]).not.toHaveProperty('request');
});

it('ZUG-13 AK2: with an answer that fails should keep the request open', async () => {
  const asked = notification('a', { kind: 'access_requested', request: 'request' });
  server.loadNotifications.mockResolvedValue(page([asked]));
  vi.mocked(answerRequest).mockRejectedValue(new ApiError('domain_not_allowed', null));
  const { items, loadMore, answer } = useNotifications();
  await loadMore();

  await expect(answer(asked, 'view')).rejects.toThrow();

  expect(items.value).toEqual([asked]);
});
