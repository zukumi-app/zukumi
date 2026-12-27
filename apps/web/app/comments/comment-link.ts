import type { Id, Thread } from '@zukumi/model';

const mark = '#comment=';

/** Leads to a comment, by its own id or by that of its thread. */
export function commentPath(board: Id, comment: Id): string {
  return `/boards/${board}${mark}${comment}`;
}

/** What an address leads to. */
export function linkedComment(hash: string): Id | null {
  return hash.startsWith(mark) ? hash.slice(mark.length) : null;
}

/** The search names a comment, everything else its thread. */
export function threadWith(threads: ReadonlyMap<Id, Thread>, id: Id): Id | null {
  if (threads.has(id)) return id;
  const found = [...threads.values()].find(({ comments }) =>
    comments.some((comment) => comment.id === id && comment.body !== null),
  );
  return found?.id ?? null;
}
