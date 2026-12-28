import type { Id } from '@zukumi/model';
import { mentionedIn, type CommentBody, type Thread } from '@zukumi/model/service';
import { type ThreadFilter, type ReadUntil, writtenIn, type ChosenChanges } from './threads';

export function isUnread(thread: Thread, own: Id, readUntil: ReadUntil): boolean {
  const until = readUntil[thread.id];
  return writtenIn(thread).some(
    ({ author, at }) =>
      author !== own && (until === undefined || Date.parse(at) > Date.parse(until)),
  );
}

/** The threads as they will be once the server has done what the person has just chosen. */
export function withChosen(
  threads: ReadonlyMap<Id, Thread>,
  { isResolved, isRemoved }: ChosenChanges,
): ReadonlyMap<Id, Thread> {
  const next = new Map<Id, Thread>();
  for (const [id, thread] of threads) {
    const resolved = isResolved(id) ?? thread.isResolved;
    const isShorter = thread.comments.some((comment) => isRemoved(comment.id));
    if (!isShorter && resolved === thread.isResolved) {
      next.set(id, thread);
      continue;
    }
    const comments = thread.comments.map((comment) =>
      isRemoved(comment.id) ? { ...comment, body: null } : comment,
    );
    const changed = { ...thread, isResolved: resolved, comments };
    // Without any comment there is nothing left to show.
    if (writtenIn(changed).length > 0) next.set(id, changed);
  }
  return next;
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
