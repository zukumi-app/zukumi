import type {
  BoardComments,
  CommentBody,
  Id,
  PersonRef,
  ServerMessage,
  Thread,
  ThreadAnchor,
} from '@zukumi/model';
import { readonly, shallowRef, type Ref } from 'vue';
import { failureCode } from '../api/request';
import * as routes from './routes';
import { isUnread, writtenIn, type ReadUntil } from './threads';

export type ThreadsMessage = Extract<ServerMessage, { type: 'threads' }>;

/** The comments of the open board. All changes fail with the error of the request. */
export interface Comments {
  /** `null` until loaded, and for good if the server offers none. */
  readonly threads: Readonly<Ref<ReadonlyMap<Id, Thread> | null>>;
  readonly people: Readonly<Ref<ReadonlyMap<Id, PersonRef>>>;
  readonly readUntil: Readonly<Ref<ReadUntil>>;
  load(): Promise<void>;
  receive(message: ThreadsMessage): void;
  /** Remembers names before the server mentions them. */
  meet(people: readonly PersonRef[]): void;
  /** Answers with the new thread. */
  start(anchor: ThreadAnchor, body: CommentBody): Promise<Id>;
  reply(thread: Id, body: CommentBody): Promise<void>;
  edit(thread: Id, comment: Id, body: CommentBody): Promise<void>;
  remove(thread: Id, comment: Id): Promise<void>;
  restore(thread: Id, comment: Id): Promise<void>;
  resolve(thread: Id, isResolved: boolean): Promise<void>;
  /** Only the person itself ever learns this. */
  markAsRead(thread: Id): Promise<void>;
}

export function useComments(board: Id, own: () => Id): Comments {
  const threads = shallowRef<ReadonlyMap<Id, Thread> | null>(null);
  const people = shallowRef<ReadonlyMap<Id, PersonRef>>(new Map());
  const readUntil = shallowRef<ReadUntil>({});
  const newIds = createIds();
  /** Gone since the last request for all comments began. Its answer may still contain them. */
  let removed = new Set<Id>();

  function meet(known: readonly PersonRef[]): void {
    people.value = new Map([
      ...people.value,
      ...known.map((person) => [person.id, person] as const),
    ]);
  }

  /** Whatever the order in which answers and messages arrive, the newer version stays. */
  function take(changed: readonly Thread[], gone: ReadonlySet<Id> = new Set()): void {
    const next = new Map(threads.value);
    for (const thread of changed) {
      if ((next.get(thread.id)?.version ?? 0) <= thread.version) next.set(thread.id, thread);
    }
    for (const id of gone) next.delete(id);
    threads.value = next;
  }

  async function load(): Promise<void> {
    removed = new Set();
    const before = [...(threads.value?.keys() ?? [])];
    let loaded: BoardComments;
    try {
      loaded = await routes.loadComments(board);
    } catch (error) {
      if (failureCode(error) === 'not_found') return;
      throw error;
    }
    meet(loaded.people);
    readUntil.value = loaded.readUntil;
    const present = new Set(loaded.threads.map(({ id }) => id));
    // What the answer no longer contains was removed while the connection was lost.
    const missing = before.filter((id) => !present.has(id));
    take(loaded.threads, new Set([...missing, ...removed]));
  }

  async function restore(thread: Id, comment: Id): Promise<void> {
    take([await routes.restoreComment(board, thread, comment)]);
  }

  return {
    threads: readonly(threads) as Comments['threads'],
    people: readonly(people) as Comments['people'],
    readUntil: readonly(readUntil),
    load,
    receive: (message) => {
      meet(message.people);
      for (const id of message.removed) removed.add(id);
      for (const { id } of message.threads) removed.delete(id);
      // Before the first answer there is nothing to add to.
      if (threads.value !== null) take(message.threads, new Set(message.removed));
    },
    meet,
    start: async (anchor, body) => {
      const { first: id, second: comment, done } = newIds({ anchor, body });
      take([await routes.startThread(board, { id, comment, anchor, body })]);
      done();
      return id;
    },
    reply: async (thread, body) => {
      const { first: id, done } = newIds({ thread, body });
      take([await routes.reply(board, thread, { id, body })]);
      done();
    },
    edit: async (thread, comment, body) => {
      take([await routes.editComment(board, thread, comment, body)]);
    },
    remove: async (thread, comment) => {
      await routes.removeComment(board, thread, comment);
      const known = threads.value?.get(thread);
      if (known === undefined) return;
      const comments = known.comments.map((entry) =>
        entry.id === comment ? { ...entry, body: null } : entry,
      );
      const rest = { ...known, comments };
      if (writtenIn(rest).length > 0) take([rest]);
      else take([], new Set([thread]));
    },
    restore,
    resolve: async (thread, isResolved) => {
      take([await routes.resolveThread(board, thread, isResolved)]);
    },
    markAsRead: async (id) => {
      const thread = threads.value?.get(id);
      const last = thread?.comments.at(-1);
      if (thread === undefined || last === undefined) return;
      if (!isUnread(thread, own(), readUntil.value)) return;
      readUntil.value = { ...readUntil.value, [id]: last.at };
      await routes.markAsRead(board, id, last.at);
    },
  };
}

/** A repeated attempt keeps its ids, so that the server recognises it. Another text gets new ones. */
function createIds(): (content: unknown) => { first: Id; second: Id; done: () => void } {
  let attempt: { readonly content: string; readonly first: Id; readonly second: Id } | null = null;
  return (content) => {
    const wanted = JSON.stringify(content);
    if (attempt?.content !== wanted) {
      attempt = { content: wanted, first: crypto.randomUUID(), second: crypto.randomUUID() };
    }
    const { first, second } = attempt;
    return {
      first,
      second,
      done: () => {
        attempt = null;
      },
    };
  };
}
