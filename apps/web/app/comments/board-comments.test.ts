import type { ThreadAnchor } from '@zukumi/model/service';
import { shallowRef } from 'vue';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { meOf, preferencesOf, signedIn } from '../session/test-support';
import { copyWhenReady } from '../sharing/clipboard';
import { comment, jonas, mira, thread, words } from './test-support';
import { showNotice } from './test-support/thread-page';
import {
  server,
  middle,
  live,
  preparePage,
  openThread,
  gone,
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

it('ZUS-07 AK3: with the note deleted while writing a reply should keep the text and say so', async () => {
  const comments = await openThread();
  comments.draft.value = { text: 'A long answer', mentions: [] };

  comments.receive(gone);

  expect(comments.opened.value).toEqual({ type: 'new', anchor: middle });
  expect(comments.draft.value.text).toBe('A long answer');
  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'comments.rescued' });
});

it('ZUS-07 AK7: with the comments hidden should only pin the open one', async () => {
  signedIn.value = meOf({ person: mira, preferences: preferencesOf({ showComments: false }) });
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

it('with more typed while a reply is on its way should keep only what is not sent yet', async () => {
  const comments = await openThread();
  const answer = Promise.withResolvers<ReturnType<typeof thread>>();
  server.reply.mockReturnValue(answer.promise);
  comments.draft.value = { text: 'First', mentions: [] };
  const sending = comments.send(words('First'));
  comments.draft.value = { text: 'First and second', mentions: [] };

  answer.resolve(thread({ version: 2, comments: [comment(), comment({ id: 'reply' })] }));
  await sending;

  expect(comments.draft.value.text).toBe('and second');
});

it('with the beginning changed while a reply is on its way should keep the whole text', async () => {
  const comments = await openThread();
  const answer = Promise.withResolvers<ReturnType<typeof thread>>();
  server.reply.mockReturnValue(answer.promise);
  comments.draft.value = { text: 'First', mentions: [] };
  const sending = comments.send(words('First'));
  comments.draft.value = { text: 'At first', mentions: [] };

  answer.resolve(thread({ version: 2, comments: [comment(), comment({ id: 'reply' })] }));
  await sending;

  expect(comments.draft.value.text).toBe('At first');
});

it('ZUS-07 AK1: with more typed while a new comment is on its way should go on with it as a reply', async () => {
  const comments = await loadedWith();
  const arrived = Promise.withResolvers<undefined>();
  server.startThread.mockImplementation(async (_board, { id }) => {
    await arrived.promise;
    return thread({ id });
  });
  comments.begin(middle);
  comments.draft.value = { text: 'Who has', mentions: [] };
  const sending = comments.send(words('Who has'));
  comments.draft.value = { text: 'Who has the key?', mentions: [] };

  arrived.resolve(undefined);
  await sending;

  expect(comments.openedThread.value).not.toBeNull();
  expect(comments.draft.value.text).toBe('the key?');
});

it('with the first answer lost should ask once more by itself', async () => {
  vi.useFakeTimers();
  server.loadComments
    .mockRejectedValueOnce(new Error('lost'))
    .mockResolvedValue({ threads: [thread()], people: [], readUntil: {} });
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

  expect(comments.threads.value?.size).toBe(1);
  expect(showNotice).not.toHaveBeenCalled();
});

it('ZUS-07 AK1: with nothing loaded yet should offer comments at once and open the field', async () => {
  const { useBoardComments } = await import('./board-comments');
  const comments = useBoardComments('board', {
    session: shallowRef(null),
    right: shallowRef('comment' as const),
    handle: shallowRef(null),
    isIncognito: shallowRef(false),
  });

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

it('ZUS-07 AK1: with a new comment sent should put it at its place, open it and forget the draft', async () => {
  const comments = await loadedWith();
  server.startThread.mockImplementation((_board, { id, anchor }) =>
    Promise.resolve(thread({ id, anchor })),
  );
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
  const comments = useBoardComments('board', {
    session: shallowRef(null),
    right: shallowRef('full' as const),
    handle: shallowRef({ reveal: () => undefined, placeFor }),
    isIncognito: shallowRef(false),
  });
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
    expect.objectContaining({ text: 'comments.deleted', stays: true, about: 'comment' }),
  );
});

it('ZUS-07 AK3: with "Undo" pressed while something else is being sent should still bring the comment back', async () => {
  const comments = await openThread();
  server.restoreComment.mockResolvedValue(thread({ version: 2 }));
  await comments.remove('comment');
  server.startThread.mockReturnValue(Promise.withResolvers<never>().promise);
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
  server.resolveThread.mockImplementation((_board, _thread, isResolved) =>
    Promise.resolve(thread({ version: ++version, isResolved })),
  );
  await comments.resolve(true);
  const whileResolved = [comments.opened.value, comments.pins.value];

  showNotice.mock.calls[0]?.[0].action?.run();

  await vi.waitFor(() => {
    expect(comments.pins.value).toHaveLength(1);
  });
  expect(whileResolved).toEqual([null, []]);
});
