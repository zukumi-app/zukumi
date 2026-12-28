import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import {
  boardCommentsSchema,
  notificationPageSchema,
  problemSchema,
  threadSchema,
  type BoardComments,
  type CommentBody,
  type NotificationPage,
  type ProblemCode,
  type Thread,
  type ThreadAnchor,
} from '@zukumi/model/service';
import type { Answer, Client } from './client.ts';

export const somewhere: ThreadAnchor = { type: 'point', at: { x: 10, y: 20 } };

export function saying(text: string, ...mentioned: readonly Id[]): CommentBody {
  return [
    { type: 'text', text },
    ...mentioned.map((person) => ({ type: 'mention', person }) as const),
  ];
}

export function commentsOf(client: Client, board: Id): Promise<BoardComments> {
  return client.get(`/api/boards/${board}/comments`, boardCommentsSchema);
}

export function notificationsOf(client: Client, cursor?: string): Promise<NotificationPage> {
  const query = cursor === undefined ? '' : `?cursor=${cursor}`;
  return client.get(`/api/me/notifications${query}`, notificationPageSchema);
}

export function askThread(
  client: Client,
  board: Id,
  body: CommentBody,
  {
    anchor = somewhere,
    id = randomUUID(),
    comment = randomUUID(),
  }: { anchor?: ThreadAnchor; id?: Id; comment?: Id } = {},
): Promise<Answer> {
  return client.request('POST', `/api/boards/${board}/comments`, {
    body: { id, comment, anchor, body },
  });
}

export function askReply(
  client: Client,
  board: Id,
  thread: Id,
  body: CommentBody,
): Promise<Answer> {
  return client.request('POST', `/api/boards/${board}/comments/${thread}`, {
    body: { id: randomUUID(), body },
  });
}

/** Fails if the comment is refused. */
export async function startThread(
  client: Client,
  board: Id,
  body: CommentBody,
  anchor: ThreadAnchor = somewhere,
): Promise<Thread> {
  return threadSchema.parse((await askThread(client, board, body, { anchor })).body);
}

export async function reply(
  client: Client,
  board: Id,
  thread: Id,
  body: CommentBody,
): Promise<Thread> {
  return threadSchema.parse((await askReply(client, board, thread, body)).body);
}

export function firstComment({ comments: [first] }: Thread): Id {
  if (first === undefined) throw new Error('A thread has at least one comment');
  return first.id;
}

export function pathOf(board: Id, { id }: Thread, comment?: Id): string {
  return `/api/boards/${board}/comments/${id}${comment === undefined ? '' : `/${comment}`}`;
}

export function problemOf({ body }: Answer): ProblemCode {
  return problemSchema.parse(body).code;
}
