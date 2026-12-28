import type { Id } from '@zukumi/model';
import type { Comment, CommentBody, Thread } from '@zukumi/model/service';

export const threadFilters = ['open', 'unread', 'mine', 'resolved'] as const;
export type ThreadFilter = (typeof threadFilters)[number];

/** By thread, up to when the person has read it. */
export type ReadUntil = Readonly<Record<Id, string>>;

/** A comment that still has its text. */
export type WrittenComment = Comment & { body: CommentBody };

/** Oldest first, without the deleted ones. */
export function writtenIn({ comments }: Thread): WrittenComment[] {
  return comments.filter((comment): comment is WrittenComment => comment.body !== null);
}

export interface ChosenChanges {
  /** `undefined` for a thread nobody has just resolved or taken up again. */
  isResolved: (thread: Id) => boolean | undefined;
  isRemoved: (comment: Id) => boolean;
}
