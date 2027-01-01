import { shallowRef } from 'vue';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../api/request';
import { comment, thread, words } from './test-support';
import { showNotice } from './test-support/thread-page';
import {
  server,
  middle,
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

const written = (text: string) => ({ text, mentions: [] });

it('ZUS-07 AK1: with a new comment sent before all others are loaded should leave the begun reply in its thread', async () => {
  const reply = JSON.stringify([['5a1d9c7e-2b64-4f0a-8c3d-7e6f5a4b3c21', written('Half a reply')]]);
  vi.stubGlobal('sessionStorage', {
    getItem: () => reply,
    setItem: () => undefined,
    removeItem: () => undefined,
  });
  server.startThread.mockImplementation((_board, { id }) => Promise.resolve(thread({ id })));
  const { useBoardComments } = await import('./board-comments');
  const comments = useBoardComments('board', {
    session: shallowRef(live),
    right: shallowRef('full' as const),
    handle: shallowRef(null),
    isIncognito: shallowRef(false),
  });
  comments.begin(middle);
  comments.draft.value = written('Who has the key?');

  await comments.send(words('Who has the key?'));

  expect([...comments.changes.value]).toEqual([
    ['5a1d9c7e-2b64-4f0a-8c3d-7e6f5a4b3c21', written('Half a reply')],
  ]);
  expect(showNotice).not.toHaveBeenCalled();
});

it('ZUS-07 AK1: with another new comment begun while the first is on its way should keep all of its text', async () => {
  const comments = await loadedWith();
  const answer = Promise.withResolvers<ReturnType<typeof thread>>();
  server.startThread.mockReturnValue(answer.promise);
  comments.begin(middle);
  comments.draft.value = written('Plan');
  const sending = comments.send(words('Plan'));
  comments.close();
  comments.begin({ type: 'point', at: { x: 90, y: 90 } });
  comments.draft.value = written('Planung');

  answer.resolve(thread({ id: 'started' }));
  await sending;

  expect(comments.draft.value.text).toBe('Planung');
});

it('ZUS-07 AK3: with the comment changed in another tab should say so, keep the text and replace it only when saved again', async () => {
  const comments = await openThread();
  const before = words('Is this still right?');
  comments.keepChange('comment', { ...written('Mine'), from: before });
  server.editComment.mockRejectedValueOnce(new ApiError('version_mismatch'));
  const others = thread({ version: 2, comments: [comment({ body: words('Theirs') })] });
  comments.receive({ type: 'threads', threads: [others], removed: [], people: [] });

  await comments.edit('comment', words('Mine'));
  const kept = comments.changes.value.get('comment')?.text;
  server.editComment.mockResolvedValue(thread({ version: 3 }));
  await comments.edit('comment', words('Mine'));

  expect(kept).toBe('Mine');
  expect(showNotice).toHaveBeenCalledExactlyOnceWith({ text: 'comments.changedElsewhere' });
  expect(server.editComment.mock.calls.map(([, , , change]) => change)).toEqual([
    { body: words('Mine'), from: before },
    { body: words('Mine'), from: words('Theirs') },
  ]);
});

it('ZUS-07 AK3: with "Undo" failing should offer it again', async () => {
  const comments = await openThread();
  await comments.remove('comment');
  server.restoreComment.mockRejectedValueOnce(new ApiError('offline'));
  showNotice.mock.calls[0]?.[0].action?.run();
  await vi.waitFor(() => {
    expect(showNotice).toHaveBeenCalledTimes(3);
  });
  server.restoreComment.mockResolvedValue(thread({ version: 2 }));

  showNotice.mock.calls[2]?.[0].action?.run();

  await vi.waitFor(() => {
    expect(comments.threads.value?.size).toBe(1);
  });
  expect(showNotice.mock.calls.map(([{ text }]) => text)).toEqual([
    'comments.deleted',
    'problem',
    'comments.deleted',
  ]);
});
