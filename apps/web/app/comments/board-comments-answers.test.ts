import { nextTick, shallowRef } from 'vue';
import { beforeEach, expect, it, vi } from 'vitest';
import { inviteToBoard } from '../access/routes';
import { ApiError } from '../api/request';
import { copyWhenReady } from '../sharing/clipboard';
import { comment, jonas, mira, thread, words } from './test-support';
import { showNotice } from './test-support/thread-page';
import {
  server,
  middle,
  navigateTo,
  route,
  type Session,
  live,
  preparePage,
  openThread,
  loadedWith,
} from './test-support/open-thread';

vi.mock('./routes');

vi.mock('../access/routes');

vi.mock('../api/routes');

vi.mock(import('~/notice/notices'), () => ({ showNotice }));

vi.mock(import('~/notifications/unread'), () => ({ setUnread: () => undefined }));

vi.mock(import('~/people/present'), () => ({ presentPersons: () => [] }));

vi.mock(import('~/people/use-person-name'), () => ({
  usePersonName:
    () =>
    ({ name }) =>
      name ?? '',
}));

vi.mock(import('~/session/session'), async () => {
  const { signedIn: currentMe } = await import('~/session/test-support');
  return { currentMe };
});

vi.mock(import('~/sharing/clipboard'), () => ({ copyWhenReady: vi.fn() }));

beforeEach(preparePage);

it('ZUS-07 AK3: with a resolved thread taken up again should stay open and say nothing', async () => {
  const comments = await loadedWith(thread({ version: 2, isResolved: true }));
  comments.open('thread');
  server.resolveThread.mockResolvedValue(thread({ version: 3 }));

  await comments.resolve(false);

  expect(comments.openedThread.value?.isResolved).toBe(false);
  expect(showNotice).not.toHaveBeenCalled();
});

it.each([
  ['delete', () => server.removeComment.mockRejectedValue(new ApiError('not_found'))],
  ['resolve', () => server.resolveThread.mockRejectedValue(new ApiError('not_found'))],
] as const)(
  'with a request to %s refused should change nothing and say why',
  async (what, fail) => {
    const comments = await openThread();
    fail();

    await (what === 'delete' ? comments.remove('comment') : comments.resolve(true));

    expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'comments.gone' });
    expect(comments.openedThread.value?.isResolved).toBe(false);
  },
);

it.each([
  [
    'resolved',
    (answer: Promise<never>) => vi.mocked(server.resolveThread).mockReturnValue(answer),
    true,
  ],
  [
    'deleted',
    (answer: Promise<never>) => vi.mocked(server.removeComment).mockReturnValue(answer),
    false,
  ],
] as const)(
  'ZUS-07 AK3: with a thread %s should take its pin away before the server has answered, and bring it back if refused',
  async (_what, request, isResolving) => {
    const comments = await openThread();
    const answer = Promise.withResolvers<never>();
    request(answer.promise);
    const changing = isResolving ? comments.resolve(true) : comments.remove('comment');
    const meanwhile = [comments.pins.value.length, comments.anchor.value];

    answer.reject(new ApiError('not_found'));
    await changing;

    expect(meanwhile).toEqual([0, null]);
    expect(comments.pins.value).toHaveLength(1);
    expect(comments.openedThread.value?.id).toBe('thread');
    expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'comments.gone' });
  },
);

it('ZUS-07 AK3: with a refused thread and another one open by then should leave that open', async () => {
  const comments = await openThread();
  const other = thread({ id: 'other', comments: [comment({ id: 'second' })] });
  comments.receive({ type: 'threads', threads: [other], removed: [], people: [] });
  const answer = Promise.withResolvers<never>();
  server.resolveThread.mockReturnValue(answer.promise);
  const resolving = comments.resolve(true);
  comments.open('other');

  answer.reject(new ApiError('offline'));
  await resolving;

  expect(comments.openedThread.value?.id).toBe('other');
});

it('ZUS-07 AK1: with a reply on its way should still send a change to another comment', async () => {
  const comments = await openThread();
  server.reply.mockReturnValue(Promise.withResolvers<never>().promise);
  server.editComment.mockResolvedValue(thread({ version: 2 }));
  void comments.send(words('A long answer'));

  await comments.edit('comment', words('Better words'));

  expect(server.editComment).toHaveBeenCalledOnce();
  expect([comments.isSending('thread'), comments.isSending('comment')]).toEqual([true, false]);
});

it('with "Send" pressed twice should send the reply once', async () => {
  const comments = await openThread();
  server.reply.mockReturnValue(Promise.withResolvers<never>().promise);
  void comments.send(words('A long answer'));

  await comments.send(words('A long answer'));

  expect(server.reply).toHaveBeenCalledOnce();
});

it('with the card closed a moment before should send nothing any more', async () => {
  const comments = await openThread();
  comments.close();

  await comments.send(words('Too late'));
  await comments.edit('comment', words('Too late'));
  await comments.remove('comment');
  await comments.resolve(true);
  await comments.copyLink();

  const { reply, startThread, editComment, removeComment, resolveThread } = server;
  for (const request of [reply, startThread, editComment, removeComment, resolveThread]) {
    expect(request).not.toHaveBeenCalled();
  }
  expect(showNotice).not.toHaveBeenCalled();
});

it('ZUS-07 AK3: with a browser that refuses to copy should show the address until it is closed', async () => {
  vi.stubGlobal('location', { origin: 'https://board.test' });
  vi.mocked(copyWhenReady).mockResolvedValue(false);
  const comments = await openThread();

  await comments.copyLink();

  expect(showNotice).toHaveBeenCalledExactlyOnceWith({
    text: 'comments.linkShown',
    stays: true,
    topic: 'address',
  });
});

it.each([
  ['its thread', '#comment=thread', 'thread', []],
  ['one of its comments', '#comment=comment', 'thread', []],
  ['nothing that is still there', '#comment=gone', undefined, [[{ text: 'comments.gone' }]]],
])(
  'ZUS-07 AK3: with a link that leads to %s should follow it and work again later',
  async (_case, hash, opened, notices) => {
    const comments = await loadedWith();

    route.hash = hash;
    await nextTick();

    expect(comments.openedThread.value?.id).toBe(opened);
    expect(showNotice.mock.calls).toEqual(notices);
    expect(navigateTo).toHaveBeenCalledExactlyOnceWith({ hash: '' }, { replace: true });
  },
);

it('ZUS-07 AK1: with a pin pressed twice should open its thread and close it again', async () => {
  const comments = await loadedWith();

  comments.press('thread');
  const first = comments.openedThread.value?.id;
  comments.press('thread');

  expect([first, comments.opened.value]).toEqual(['thread', null]);
});

it('ZUS-07 AK1: with a new comment begun should show where it goes until its pin is pressed', async () => {
  const comments = await loadedWith();
  comments.begin(middle);
  const begun = comments.pins.value.at(-1);

  comments.press(begun?.id ?? '');

  expect(begun).toMatchObject({ anchor: middle, sign: '+', isOpen: true });
  expect(comments.pins.value.map(({ id }) => id)).toEqual(['thread']);
});

it('ZUG-11 AK1: with the right to view only should not begin a comment', async () => {
  const { useBoardComments } = await import('./board-comments');
  const comments = useBoardComments('board', {
    session: shallowRef(null),
    right: shallowRef('view' as const),
    handle: shallowRef(null),
    isIncognito: shallowRef(false),
  });

  comments.begin(middle);

  expect(comments.opened.value).toBeNull();
});

it('ZUS-07 AK4: with a comment nobody has read yet should mark its pin until the thread is opened', async () => {
  const comments = await loadedWith(thread({ id: 'second', comments: [comment({ id: 'other' })] }));
  const second = () => comments.pins.value.find(({ id }) => id === 'second');
  const before = [comments.unread.value, second()?.isUnread, second()?.label];

  comments.open('second');
  await nextTick();

  expect(before).toEqual([1, true, 'comments.pinUnread']);
  expect([comments.unread.value, second()?.isUnread]).toEqual([0, false]);
});

it('with comments of the own person and of somebody who has gone should name both', async () => {
  const comments = await loadedWith();

  const names = [mira.id, 'somebody'].map(comments.nameOf);

  expect(names).toEqual(['Mira Beispiel', 'comments.former']);
});

it.each([
  ['forbidden', 'comments.excluded'],
  ['rate_limited', 'comments.tooManyInvited'],
] as const)(
  'ZUS-08 AK1: with an invitation refused because of "%s" should say why',
  async (code, explanation) => {
    const comments = await openThread();
    vi.mocked(inviteToBoard).mockRejectedValue(new ApiError(code));

    await comments.invite(jonas);

    expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: explanation });
  },
);

it('with the connection lost and back should load once more, and otherwise only once', async () => {
  server.loadComments.mockResolvedValue({ threads: [thread()], people: [], readUntil: {} });
  const { useBoardComments } = await import('./board-comments');
  const session = shallowRef<Session>(live);
  const comments = useBoardComments('board', {
    session,
    right: shallowRef('full' as const),
    handle: shallowRef(null),
    isIncognito: shallowRef(false),
  });
  comments.receive({ type: 'notified', unread: 0 });
  comments.receive({ type: 'notified', unread: 1 });
  const before = server.loadComments.mock.calls.length;

  session.value = { connection: { type: 'waiting' }, people: [] };
  comments.receive({ type: 'notified', unread: 1 });

  expect([before, server.loadComments.mock.calls.length]).toEqual([1, 2]);
});

it('with no answer twice should say so and try again with the next message', async () => {
  vi.useFakeTimers();
  server.loadComments.mockRejectedValue(new ApiError('offline'));
  const { useBoardComments } = await import('./board-comments');
  const comments = useBoardComments('board', {
    session: shallowRef(live),
    right: shallowRef('full' as const),
    handle: shallowRef(null),
    isIncognito: shallowRef(false),
  });
  comments.receive({ type: 'notified', unread: 0 });
  await vi.advanceTimersByTimeAsync(3_000);
  vi.useRealTimers();
  server.loadComments.mockResolvedValue({ threads: [thread()], people: [], readUntil: {} });

  comments.receive({ type: 'notified', unread: 0 });

  await vi.waitFor(() => {
    expect(comments.threads.value?.size).toBe(1);
  });
  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'problem' });
});
