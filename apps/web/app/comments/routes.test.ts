import type { CommentBody, PersonRef, Thread } from '@zukumi/model/service';
import { afterEach, expect, it, vi } from 'vitest';
import { answerRequests } from '../workshop/test-support';
import {
  editComment,
  loadComments,
  loadMentionable,
  markAsRead,
  removeComment,
  reply,
  resolveThread,
  restoreComment,
  startThread,
} from './routes';
import { at, words } from './test-support';

const board = '3f0c2f5e-8a53-4b0e-9d6f-0d5a4c1f7b11';
const id = '5a1d9c7e-2b64-4f0a-8c3d-7e6f5a4b3c21';
const comment = '7c2e8d13-3a75-4d2b-9a1f-8b0c4d6e2f33';
const person = '8d3f6a44-6f0e-4a53-9f3b-0c5a7d1e2b90';
const path = `/api/boards/${board}/comments`;
const jonas: PersonRef = { id: person, name: 'Jonas', color: 'ocean', label: null };
const body: CommentBody = words('Who has the key?');
const anchor = { type: 'point', at: { x: 4, y: 2 } } as const;
const thread: Thread = {
  id,
  version: 3,
  anchor,
  isResolved: false,
  comments: [{ id: comment, author: person, at: at('12:00'), isEdited: false, body }],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it('ZUS-07 AK1: with a board opened should load its comments with the names and what has been read', async () => {
  const all = { threads: [thread], people: [jonas], readUntil: { [id]: at('12:00') } };
  const asked = answerRequests(all);

  const loaded = await loadComments(board);

  expect(loaded).toEqual(all);
  expect(asked()).toMatchObject([{ method: 'GET', path, body: null }]);
});

it.each([
  [
    'a comment at a new place',
    () => startThread(board, { id, comment, anchor, body }),
    ...(['POST', '', { id, comment, anchor, body }] as const),
  ],
  [
    'a reply',
    () => reply(board, id, { id: comment, body }),
    ...(['POST', `/${id}`, { id: comment, body }] as const),
  ],
  [
    'another text',
    () => editComment(board, id, comment, { body }),
    ...(['PATCH', `/${id}/${comment}`, { body }] as const),
  ],
  [
    'a deleted comment brought back',
    () => restoreComment(board, id, comment),
    ...(['POST', `/${id}/${comment}/restore`, null] as const),
  ],
  [
    'a thread resolved',
    () => resolveThread(board, id, true),
    ...(['PUT', `/${id}/resolved`, { isResolved: true }] as const),
  ],
] as const)(
  'ZUS-07 AK1, AK3: with %s should send it and give the whole thread as it is now',
  async (...[, act, method, rest, sent]) => {
    const asked = answerRequests(thread);

    const answer = await act();

    expect(asked()).toMatchObject([{ method, path: path + rest, body: sent }]);
    expect(answer).toEqual(thread);
  },
);

it('ZUS-07 AK3: with a comment deleted should ask for nothing but that', async () => {
  const asked = answerRequests(null);

  await removeComment(board, id, comment);

  expect(asked()).toMatchObject([
    { method: 'DELETE', path: `${path}/${id}/${comment}`, body: null },
  ]);
});

it('ZUS-07 AK4: with a thread read should tell up to when, so that newer comments stay unread', async () => {
  const asked = answerRequests(null);

  await markAsRead(board, id, at('12:00'));

  expect(asked()).toMatchObject([
    { method: 'PUT', path: `${path}/${id}/read`, body: { until: at('12:00') } },
  ]);
});

it('ZUS-08 AK1: with "@" typed should ask whom a comment can mention', async () => {
  const asked = answerRequests({ people: [jonas] });

  const people = await loadMentionable(board);

  expect(people).toEqual([jonas]);
  expect(asked()).toMatchObject([{ method: 'GET', path: `${path}/people` }]);
});

it('with an answer that is no thread should refuse it instead of showing it', async () => {
  answerRequests({ ...thread, version: 0 });

  await expect(reply(board, id, { id: comment, body })).rejects.toMatchObject({
    code: 'unexpected',
  });
});

it('ZUS-07 AK5: with a hidden round running should pass on why the server refuses a comment', async () => {
  const problem = { type: 'about:blank', status: 409, code: 'round_running', requestId: comment };
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json(problem, { status: 409 })));

  await expect(startThread(board, { id, comment, anchor, body })).rejects.toMatchObject({
    code: 'round_running',
    requestId: comment,
  });
});
