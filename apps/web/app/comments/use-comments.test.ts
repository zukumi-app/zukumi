import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Thread } from '@zukumi/model/service';
import { ApiError } from '../api/request';
import * as routes from './routes';
import { at, comment, jonas, mira, thread, words } from './test-support';
import { useComments, type ThreadsMessage } from './use-comments';

vi.mock('./routes');
const server = vi.mocked(routes);

beforeEach(() => {
  vi.resetAllMocks();
});

const message = (changes: Partial<ThreadsMessage> = {}): ThreadsMessage => ({
  type: 'threads',
  threads: [],
  removed: [],
  people: [],
  ...changes,
});

/** The comments as Mira sees them. */
async function loaded(...threads: Thread[]) {
  server.loadComments.mockResolvedValue({ threads, people: [jonas], readUntil: {} });
  const comments = useComments('board', () => mira.id);
  await comments.load();
  return comments;
}

const anchor = { type: 'object', object: 'note' } as const;

describe('loading and live messages', () => {
  it('with a server that offers no comments should stay without them', async () => {
    server.loadComments.mockRejectedValue(new ApiError('not_found'));
    const comments = useComments('board', () => mira.id);

    await comments.load();

    expect(comments.threads.value).toBeNull();
  });

  it('ZUS-07 AK3: with an answer of somebody else should show it', async () => {
    const comments = await loaded(thread());
    const answered = thread({ version: 2, comments: [comment(), comment({ id: 'answer' })] });

    comments.receive(message({ threads: [answered] }));

    expect(comments.threads.value?.get('thread')).toEqual(answered);
  });

  it('with an older version arriving late should keep the newer one', async () => {
    const comments = await loaded(thread({ version: 3, isResolved: true }));

    comments.receive(message({ threads: [thread({ version: 2 })] }));

    expect(comments.threads.value?.get('thread')?.isResolved).toBe(true);
  });

  it('with the object deleted should hide its thread', async () => {
    const comments = await loaded(thread());

    comments.receive(message({ removed: ['thread'] }));

    expect(comments.threads.value?.size).toBe(0);
  });

  it('with a thread removed while loading should not bring it back', async () => {
    const answer = Promise.withResolvers<Awaited<ReturnType<typeof routes.loadComments>>>();
    server.loadComments.mockReturnValue(answer.promise);
    const comments = useComments('board', () => mira.id);
    const loading = comments.load();
    comments.receive(message({ removed: ['thread'] }));

    answer.resolve({ threads: [thread()], people: [], readUntil: {} });
    await loading;

    expect(comments.threads.value?.size).toBe(0);
  });

  it('with a new connection should forget what was removed meanwhile', async () => {
    const comments = await loaded(thread(), thread({ id: 'other' }));
    server.loadComments.mockResolvedValue({ threads: [thread()], people: [], readUntil: {} });

    await comments.load();

    expect([...(comments.threads.value?.keys() ?? [])]).toEqual(['thread']);
  });
});

it('ZUS-07 AK3: with comments arriving during the first request should show them as well', async () => {
  const answer = Promise.withResolvers<Awaited<ReturnType<typeof routes.loadComments>>>();
  server.loadComments.mockReturnValue(answer.promise);
  const comments = useComments('board', () => mira.id);
  const loading = comments.load();
  const answered = thread({ version: 2, comments: [comment(), comment({ id: 'answer' })] });
  const added = thread({ id: 'added' });
  comments.receive(message({ threads: [answered, added] }));

  answer.resolve({ threads: [thread()], people: [], readUntil: {} });
  await loading;

  expect([...(comments.threads.value?.values() ?? [])]).toEqual([answered, added]);
});

describe('writing', () => {
  it('ZUS-07 AK1: with a first comment should show the new thread', async () => {
    const comments = await loaded();
    server.startThread.mockImplementation((_board, { id }) => Promise.resolve(thread({ id })));

    const id = await comments.start(anchor, words('Hello'));

    expect(comments.threads.value?.has(id)).toBe(true);
  });

  it('with a repeated attempt should use the same ids, so that nothing is saved twice', async () => {
    const comments = await loaded(thread());
    server.reply.mockRejectedValueOnce(new ApiError('offline')).mockResolvedValue(thread());
    await comments.reply('thread', words('Hello')).catch(() => undefined);

    await comments.reply('thread', words('Hello'));

    const [first, second] = server.reply.mock.calls.map(([, , { id }]) => id);
    expect(second).toBe(first);
  });

  it('with another reply sent in between should still use the same ids for the repeated one', async () => {
    const comments = await loaded(thread(), thread({ id: 'other' }));
    server.reply.mockRejectedValueOnce(new ApiError('offline')).mockResolvedValue(thread());
    await comments.reply('thread', words('Hello')).catch(() => undefined);
    await comments.reply('other', words('Bye'));

    await comments.reply('thread', words('Hello'));

    const [first, , third] = server.reply.mock.calls.map(([, , { id }]) => id);
    expect(third).toBe(first);
  });

  it('with the same words sent twice on purpose should save two comments', async () => {
    const comments = await loaded(thread());
    server.reply.mockResolvedValue(thread());
    await comments.reply('thread', words('Yes'));

    await comments.reply('thread', words('Yes'));

    const [first, second] = server.reply.mock.calls.map(([, , { id }]) => id);
    expect(second).not.toBe(first);
  });
});

describe('writing', () => {
  it('ZUS-07 AK3: with one of two comments deleted should keep the other', async () => {
    const comments = await loaded(
      thread({ comments: [comment(), comment({ id: 'answer', author: mira.id })] }),
    );

    await comments.remove('thread', 'answer');

    const bodies = comments.threads.value?.get('thread')?.comments.map(({ body }) => body);
    expect(bodies).toEqual([words('Is this still right?'), null]);
  });

  it('ZUS-07 AK3: with the last comment deleted should hide the thread', async () => {
    const comments = await loaded(thread());

    await comments.remove('thread', 'comment');

    expect(comments.threads.value?.size).toBe(0);
  });

  it('ZUS-07 AK3: with a deletion undone should show the comment again', async () => {
    const comments = await loaded(thread());
    await comments.remove('thread', 'comment');
    server.restoreComment.mockResolvedValue(thread({ version: 3 }));

    await comments.restore('thread', 'comment');

    expect(comments.threads.value?.get('thread')?.comments[0]?.body).not.toBeNull();
  });
});

describe('reading', () => {
  it('ZUS-07 AK6: with an unread thread opened should tell the server up to where', async () => {
    const comments = await loaded(thread());

    await comments.markAsRead('thread');

    expect(server.markAsRead).toHaveBeenCalledExactlyOnceWith('board', 'thread', at('12:00'));
    expect(comments.readUntil.value).toEqual({ thread: at('12:00') });
  });

  it('with nothing unread should not ask the server', async () => {
    const comments = await loaded(thread({ comments: [comment({ author: mira.id })] }));

    await comments.markAsRead('thread');

    expect(server.markAsRead).not.toHaveBeenCalled();
  });
});
