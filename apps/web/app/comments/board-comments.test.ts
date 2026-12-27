import type { ThreadAnchor } from '@zukumi/model';
import { computed, nextTick, reactive, shallowRef, watch } from 'vue';
import { beforeEach, expect, it, vi } from 'vitest';
import { inviteToBoard } from '../access/routes';
import { ApiError } from '../api/request';
import * as api from '../api/routes';
import { copyWhenReady } from '../sharing/clipboard';
import * as routes from './routes';
import { comment, jonas, mira, thread, words } from './test-support';
import type { ThreadsMessage } from './use-comments';

interface ShownNotice {
  text: string;
  action?: { label: string; run: () => void };
}
const { showNotice } = vi.hoisted(() => ({ showNotice: vi.fn<(notice: ShownNotice) => void>() }));
vi.mock('./routes');
vi.mock('../access/routes');
vi.mock('../api/routes');
vi.mock('~/notice/notices', () => ({ showNotice }));
vi.mock('~/notifications/unread', () => ({ setUnread: () => undefined }));
vi.mock('~/people/present', () => ({ presentPersons: () => [] }));
vi.mock('~/people/use-person-name', () => ({
  usePersonName: () => (person: { name: string }) => person.name,
}));
const own = vi.hoisted(() => ({ showComments: true }));
vi.mock('~/session/session', () => ({
  currentMe: { value: { person: mira, preferences: own } },
}));
vi.mock('~/sharing/clipboard', () => ({ copyWhenReady: vi.fn() }));
const server = vi.mocked(routes);
const middle: ThreadAnchor = { type: 'point', at: { x: 7, y: 7 } };
const navigateTo = vi.fn(async () => undefined);
let route: { hash: string };

beforeEach(() => {
  vi.resetAllMocks();
  own.showComments = true;
  route = reactive({ hash: '' });
  // The framework offers these without an import.
  vi.stubGlobal('computed', computed);
  vi.stubGlobal('shallowRef', shallowRef);
  vi.stubGlobal('watch', watch);
  vi.stubGlobal('useText', () => (key: string) => key);
  vi.stubGlobal('useProblemText', () => () => 'problem');
  vi.stubGlobal('useRoute', () => route);
  vi.stubGlobal('navigateTo', navigateTo);
  vi.stubGlobal('sessionStorage', {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  });
  server.markAsRead.mockResolvedValue(undefined);
  server.loadMentionable.mockResolvedValue([jonas]);
  vi.mocked(api.loadPersons).mockResolvedValue([]);
  vi.mocked(copyWhenReady).mockResolvedValue(true);
  return () => {
    vi.unstubAllGlobals();
  };
});

/** Mira has the thread open. */
async function openThread(isIncognito = shallowRef(false)) {
  server.loadComments.mockResolvedValue({ threads: [thread()], people: [jonas], readUntil: {} });
  const { useBoardComments } = await import('./board-comments');
  const session = shallowRef({ connection: { type: 'live' }, people: [] });
  const handle = shallowRef({ reveal: () => undefined, placeFor: () => middle });
  const comments = useBoardComments(
    'board',
    session as never,
    shallowRef('full' as const),
    handle,
    isIncognito,
  );
  comments.receive({ type: 'notified', unread: 0 });
  await vi.waitFor(() => {
    expect(comments.threads.value).not.toBeNull();
  });
  comments.open('thread');
  await nextTick();
  return comments;
}

const gone: ThreadsMessage = { type: 'threads', threads: [], removed: ['thread'], people: [] };

it('ZUS-07 AK3: with the note deleted while writing a reply should keep the text and say so', async () => {
  const comments = await openThread();
  comments.draft.value = { text: 'A long answer', mentions: [] };

  comments.receive(gone);

  expect(comments.opened.value).toEqual({ type: 'new', anchor: middle });
  expect(comments.draft.value.text).toBe('A long answer');
  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'comments.rescued' });
});

it('ZUS-07 AK7: with the comments hidden should only pin the open one', async () => {
  own.showComments = false;
  const comments = await openThread();

  const whileOpen = comments.pins.value.map(({ id }) => id);
  comments.close();

  expect(whileOpen).toEqual(['thread']);
  expect(comments.pins.value).toEqual([]);
});

it('with nothing written should simply close the card of a deleted thread', async () => {
  const comments = await openThread();

  comments.receive(gone);

  expect(comments.opened.value).toBeNull();
  expect(showNotice).not.toHaveBeenCalled();
});

it('ZUS-07 AK3: with "Copy link" should copy the address that leads to the open thread', async () => {
  vi.stubGlobal('location', { origin: 'https://board.test' });
  const comments = await openThread();

  await comments.copyLink();

  const [address] = vi.mocked(copyWhenReady).mock.calls.map(([text]) => text);
  expect(await address).toBe('https://board.test/boards/board#comment=thread');
  expect(showNotice).toHaveBeenCalledWith({
    text: 'comments.linkCopied',
    stays: false,
    topic: 'address',
  });
});

it('ZUS-07 AK3: with the card closed while changing a comment should still know the text', async () => {
  const comments = await openThread();
  comments.keepChange('comment', { text: 'Better words', mentions: [] });

  comments.close();
  comments.open('thread');

  expect(comments.changes.value.get('comment')?.text).toBe('Better words');
});

it('with more typed while a reply is on its way should keep what is not sent yet', async () => {
  const comments = await openThread();
  const answer = Promise.withResolvers<ReturnType<typeof thread>>();
  server.reply.mockReturnValue(answer.promise);
  comments.draft.value = { text: 'First', mentions: [] };
  const sending = comments.send(words('First'));
  comments.draft.value = { text: 'First and second', mentions: [] };

  answer.resolve(thread({ version: 2, comments: [comment(), comment({ id: 'reply' })] }));
  await sending;

  expect(comments.draft.value.text).toBe('First and second');
});

it('with the first answer lost should ask once more by itself', async () => {
  vi.useFakeTimers();
  server.loadComments
    .mockRejectedValueOnce(new Error('lost'))
    .mockResolvedValue({ threads: [thread()], people: [], readUntil: {} });
  const { useBoardComments } = await import('./board-comments');
  const comments = useBoardComments(
    'board',
    shallowRef({ connection: { type: 'live' }, people: [] }) as never,
    shallowRef('full' as const),
    shallowRef(null),
    shallowRef(false),
  );
  comments.receive({ type: 'notified', unread: 0 });

  await vi.advanceTimersByTimeAsync(3_000);
  vi.useRealTimers();

  expect(comments.threads.value?.size).toBe(1);
  expect(showNotice).not.toHaveBeenCalled();
});

it('ZUS-07 AK1: with nothing loaded yet should offer comments at once and open the field', async () => {
  const { useBoardComments } = await import('./board-comments');
  const comments = useBoardComments(
    'board',
    shallowRef(null),
    shallowRef('comment' as const),
    shallowRef(null),
    shallowRef(false),
  );

  comments.begin(middle);

  expect(comments.mayComment.value).toBe(true);
  expect(comments.opened.value).toEqual({ type: 'new', anchor: middle });
});

it('ZUS-06 AK2: with text left in a closed card should still count as not sent', async () => {
  const comments = await openThread();
  const before = comments.hasUnsent.value;
  comments.draft.value = { text: 'Half a reply', mentions: [] };

  comments.close();

  expect(before).toBe(false);
  expect(comments.hasUnsent.value).toBe(true);
});

it('WRK-04 AK13: with incognito should name nobody at pins and comments, and everybody again afterwards', async () => {
  const isIncognito = shallowRef(true);
  const comments = await openThread(isIncognito);
  const shown = () => [
    comments.pins.value[0]?.label,
    comments.nameOf(jonas.id),
    comments.people.value.size,
  ];
  const before = shown();

  isIncognito.value = false;

  expect(before).toEqual(['comments.pinUnnamed', 'comments.nameHidden', 0]);
  expect(shown()).toEqual(['comments.pin', 'Jonas Muster', 1]);
});

/** The board with these threads, none of them open. */
async function loadedWith(...threads: ReturnType<typeof thread>[]) {
  const comments = await openThread();
  comments.close();
  comments.receive({ type: 'threads', threads, removed: [], people: [] });
  return comments;
}

it('ZUS-07 AK1: with a new comment sent should put it at its place, open it and forget the draft', async () => {
  const comments = await loadedWith();
  server.startThread.mockImplementation(async (_board, { id, anchor }) => thread({ id, anchor }));
  comments.begin({ type: 'object', object: 'gone' });
  comments.draft.value = { text: 'Who has the key?', mentions: [] };

  await comments.send(words('Who has the key?'));

  expect(server.startThread.mock.calls[0]?.[1]).toMatchObject({ anchor: middle });
  expect(comments.openedThread.value?.anchor).toEqual(middle);
  expect(comments.hasUnsent.value).toBe(false);
});

it.each([
  ['a note that is gone', (anchor: ThreadAnchor) => anchor, 'comments.placeGone'],
  ['a place on a board that is gone', () => middle, 'problem.not_found'],
])('ZUS-07 AK1: with %s should say so and keep the text', async (_case, placeFor, explanation) => {
  const { useBoardComments } = await import('./board-comments');
  const comments = useBoardComments(
    'board',
    shallowRef(null),
    shallowRef('full' as const),
    shallowRef({ reveal: () => undefined, placeFor }),
    shallowRef(false),
  );
  server.startThread.mockRejectedValue(new ApiError('not_found'));
  comments.begin({ type: 'object', object: 'note' });
  comments.draft.value = { text: 'Who has the key?', mentions: [] };

  await comments.send(words('Who has the key?'));

  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: explanation });
  expect(comments.draft.value.text).toBe('Who has the key?');
});

it('with something else opened while a new comment is on its way should leave that open', async () => {
  const comments = await loadedWith();
  const answer = Promise.withResolvers<ReturnType<typeof thread>>();
  server.startThread.mockReturnValue(answer.promise);
  comments.begin(middle);
  const sending = comments.send(words('Who has the key?'));
  comments.open('thread');

  answer.resolve(thread({ id: 'started' }));
  await sending;

  expect(comments.openedThread.value?.id).toBe('thread');
});

it.each([
  ['round_running', 'comments.paused'],
  ['quota_exceeded', 'comments.full'],
  ['invalid_request', 'comments.notReachable'],
  ['offline', 'problem'],
] as const)(
  'ZUS-07 AK1: with a reply refused because of "%s" should say why and keep the text',
  async (code, explanation) => {
    const comments = await openThread();
    server.reply.mockRejectedValue(new ApiError(code));
    comments.draft.value = { text: 'A long answer', mentions: [] };

    await comments.send(words('A long answer'));

    expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: explanation });
    expect(comments.draft.value.text).toBe('A long answer');
  },
);

it('ZUS-07 AK3: with a change saved should show it and forget the draft', async () => {
  const comments = await openThread();
  const changed = comment({ body: words('Better words'), isEdited: true });
  server.editComment.mockResolvedValue(thread({ version: 2, comments: [changed] }));
  comments.keepChange('comment', { text: 'Better words', mentions: [] });

  await comments.edit('comment', words('Better words'));

  expect(comments.openedThread.value?.comments).toEqual([changed]);
  expect(comments.changes.value.has('comment')).toBe(false);
});

it('ZUS-07 AK3: with a comment deleted should bring it back with "Undo"', async () => {
  const comments = await openThread();
  server.restoreComment.mockResolvedValue(thread({ version: 2 }));
  await comments.remove('comment');
  const whileDeleted = comments.threads.value?.size;

  showNotice.mock.calls[0]?.[0].action?.run();

  await vi.waitFor(() => {
    expect(comments.threads.value?.size).toBe(1);
  });
  expect(whileDeleted).toBe(0);
  expect(showNotice).toHaveBeenCalledExactlyOnceWith(
    // Nothing else brings the comment back, so the offer must not go by itself.
    expect.objectContaining({ text: 'comments.deleted', stays: true }),
  );
});

it('ZUS-07 AK3: with "Undo" pressed while something else is being sent should still bring the comment back', async () => {
  const comments = await openThread();
  server.restoreComment.mockResolvedValue(thread({ version: 2 }));
  await comments.remove('comment');
  server.startThread.mockReturnValue(new Promise(() => undefined));
  comments.begin(middle);
  void comments.send(words('Who has the key?'));

  showNotice.mock.calls[0]?.[0].action?.run();

  await vi.waitFor(() => {
    expect(comments.threads.value?.size).toBe(1);
  });
});

it('ZUS-07 AK3: with a thread resolved should close it, take its pin away and open it again with "Undo"', async () => {
  const comments = await openThread();
  let version = 1;
  server.resolveThread.mockImplementation(async (_board, _thread, isResolved) =>
    thread({ version: ++version, isResolved }),
  );
  await comments.resolve(true);
  const whileResolved = [comments.opened.value, comments.pins.value];

  showNotice.mock.calls[0]?.[0].action?.run();

  await vi.waitFor(() => {
    expect(comments.pins.value).toHaveLength(1);
  });
  expect(whileResolved).toEqual([null, []]);
});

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
  const comments = useBoardComments(
    'board',
    shallowRef(null),
    shallowRef('view' as const),
    shallowRef(null),
    shallowRef(false),
  );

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
  const session = shallowRef({ connection: { type: 'live' }, people: [] });
  const comments = useBoardComments(
    'board',
    session as never,
    shallowRef('full' as const),
    shallowRef(null),
    shallowRef(false),
  );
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
  const comments = useBoardComments(
    'board',
    shallowRef({ connection: { type: 'live' }, people: [] }) as never,
    shallowRef('full' as const),
    shallowRef(null),
    shallowRef(false),
  );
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
