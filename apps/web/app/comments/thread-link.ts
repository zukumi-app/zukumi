import type { Id } from '@zukumi/model';
import type { Thread } from '@zukumi/model/service';
import { mark } from './comment-link';

/** Leads to a comment, by its own id or by that of its thread. */
export function commentPath(board: Id, comment: Id): string {
  return `/boards/${board}${mark}${comment}`;
}

/** The search names a comment, everything else its thread. */
export function threadWith(threads: ReadonlyMap<Id, Thread>, id: Id): Id | null {
  if (threads.has(id)) return id;
  const found = [...threads.values()].find(({ comments }) =>
    comments.some((comment) => comment.id === id && comment.body !== null),
  );
  return found?.id ?? null;
}
