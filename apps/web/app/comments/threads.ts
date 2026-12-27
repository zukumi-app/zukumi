import { mentionedIn, type Comment, type CommentBody, type Id, type Thread } from '@zukumi/model';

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

export function isUnread(thread: Thread, own: Id, readUntil: ReadUntil): boolean {
  const until = readUntil[thread.id];
  return writtenIn(thread).some(
    ({ author, at }) =>
      author !== own && (until === undefined || Date.parse(at) > Date.parse(until)),
  );
}

/** Threads for the list, the one with the latest comment first. */
export function filterThreads(
  threads: Iterable<Thread>,
  filter: ThreadFilter,
  own: Id,
  readUntil: ReadUntil,
): Thread[] {
  const fits: Readonly<Record<ThreadFilter, (thread: Thread) => boolean>> = {
    open: ({ isResolved }) => !isResolved,
    unread: (thread) => isUnread(thread, own, readUntil),
    mine: (thread) =>
      !thread.isResolved && writtenIn(thread).some(({ body }) => mentionedIn(body).includes(own)),
    resolved: ({ isResolved }) => isResolved,
  };
  return [...threads].filter(fits[filter]).toSorted((a, b) => latest(b) - latest(a));
}

function latest(thread: Thread): number {
  return Math.max(0, ...writtenIn(thread).map(({ at }) => Date.parse(at)));
}

/** The text as one string. Mentions look like they did while writing. */
export function bodyText(body: CommentBody, nameOf: (person: Id) => string): string {
  return body
    .map((part) => (part.type === 'text' ? part.text : `@${nameOf(part.person)}`))
    .join('');
}
