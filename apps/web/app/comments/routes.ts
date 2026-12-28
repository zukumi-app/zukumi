import type { Id } from '@zukumi/model';
import {
  boardCommentsSchema,
  boardPeopleSchema,
  threadSchema,
  type BoardComments,
  type CommentBody,
  type CommentCreate,
  type PersonRef,
  type Thread,
  type ThreadCreate,
} from '@zukumi/model/service';
import { command, request, type RequestOptions } from '../api/request';
import { whenSaved } from '../connection/saved-objects';

const root = (board: Id) => `/api/boards/${board}/comments`;

/** Every change answers with the whole thread. */
function send(board: Id, path: string, options: RequestOptions): Promise<Thread> {
  return request(threadSchema, `${root(board)}${path}`, options);
}

export function loadComments(board: Id): Promise<BoardComments> {
  return request(boardCommentsSchema, root(board));
}

/** Everybody the person can mention. */
export async function loadMentionable(board: Id): Promise<PersonRef[]> {
  return (await request(boardPeopleSchema, `${root(board)}/people`)).people;
}

export async function startThread(board: Id, body: ThreadCreate): Promise<Thread> {
  if (body.anchor.type === 'object') await whenSaved(body.anchor.object, 'waits');
  return send(board, '', { method: 'POST', body });
}

export function reply(board: Id, thread: Id, body: CommentCreate): Promise<Thread> {
  return send(board, `/${thread}`, { method: 'POST', body });
}

export function editComment(
  board: Id,
  thread: Id,
  comment: Id,
  body: CommentBody,
): Promise<Thread> {
  return send(board, `/${thread}/${comment}`, { method: 'PATCH', body: { body } });
}

export function removeComment(board: Id, thread: Id, comment: Id): Promise<void> {
  return command(`${root(board)}/${thread}/${comment}`, { method: 'DELETE', outlivesPage: true });
}

export function restoreComment(board: Id, thread: Id, comment: Id): Promise<Thread> {
  return send(board, `/${thread}/${comment}/restore`, { method: 'POST', outlivesPage: true });
}

export function resolveThread(board: Id, thread: Id, isResolved: boolean): Promise<Thread> {
  const body = { isResolved };
  return send(board, `/${thread}/resolved`, { method: 'PUT', body, outlivesPage: true });
}

/** Up to the time of the last comment the person has seen. */
export function markAsRead(board: Id, thread: Id, until: string): Promise<void> {
  return command(`${root(board)}/${thread}/read`, { method: 'PUT', body: { until } });
}
