import type { Id, ServerMessage } from '@zukumi/model';
import type {
  BoardComments,
  CommentBody,
  PersonRef,
  Thread,
  ThreadAnchor,
} from '@zukumi/model/service';
import { computed, readonly, shallowRef, type Ref } from 'vue';
import { failureCode } from '../api/request';
import * as routes from './routes';
import { writtenIn, type ReadUntil } from './threads';
import { isUnread } from './thread-list';

export type ThreadsMessage = Extract<ServerMessage, { type: 'threads' }>;

/** The comments of the open board. All changes fail with the error of the request. */
export interface Comments {
  /** `null` until loaded, and for good if the server offers none. */
  readonly threads: Readonly<Ref<ReadonlyMap<Id, Thread> | null>>;
  readonly people: Readonly<Ref<ReadonlyMap<Id, PersonRef>>>;
  readonly readUntil: Readonly<Ref<ReadUntil>>;
  load: () => Promise<void>;
  receive: (message: ThreadsMessage) => void;
  /** Remembers names before the server mentions them. */
  meet: (people: readonly PersonRef[]) => void;
  /** Answers with the new thread. */
  start: (anchor: ThreadAnchor, body: CommentBody) => Promise<Id>;
  reply: (thread: Id, body: CommentBody) => Promise<void>;
  edit: (thread: Id, comment: Id, body: CommentBody) => Promise<void>;
  remove: (thread: Id, comment: Id) => Promise<void>;
  restore: (thread: Id, comment: Id) => Promise<void>;
  resolve: (thread: Id, isResolved: boolean) => Promise<void>;
  /** Only the person itself ever learns this. */
  markAsRead: (thread: Id) => Promise<void>;
}

/** What is known of the comments right now. */
class KnownComments {
  readonly threads = shallowRef<ReadonlyMap<Id, Thread> | null>(null);
  readonly people = shallowRef<ReadonlyMap<Id, PersonRef>>(new Map());
  readonly readUntil = shallowRef<ReadUntil>({});
  /** Gone since the last request for all comments began. Its answer may still contain them. */
  #removed = new Set<Id>();
  /** Arrived while the first answer is on its way, which may not contain them yet. */
  #early: Thread[] = [];

  readonly meet = (known: readonly PersonRef[]): void => {
    this.people.value = new Map([
      ...this.people.value,
      ...known.map((person) => [person.id, person] as const),
    ]);
  };

  readonly receive = (message: ThreadsMessage): void => {
    this.meet(message.people);
    for (const id of message.removed) this.#removed.add(id);
    for (const { id } of message.threads) this.#removed.delete(id);
    if (this.threads.value === null) this.#early.push(...message.threads);
    else this.take(message.threads, new Set(message.removed));
  };

  /** Whatever the order in which answers and messages arrive, the newer version stays. */
  take(changed: readonly Thread[], gone: ReadonlySet<Id> = new Set()): void {
    const next = new Map(this.threads.value);
    for (const thread of changed) {
      if ((next.get(thread.id)?.version ?? 0) <= thread.version) next.set(thread.id, thread);
    }
    for (const id of gone) next.delete(id);
    this.threads.value = next;
  }

  async load(board: Id): Promise<void> {
    this.#removed = new Set();
    this.#early = [];
    const before = [...(this.threads.value?.keys() ?? [])];
    let loaded: BoardComments;
    try {
      loaded = await routes.loadComments(board);
    } catch (error) {
      if (failureCode(error) === 'not_found') return;
      throw error;
    }
    this.meet(loaded.people);
    this.readUntil.value = loaded.readUntil;
    const present = new Set(loaded.threads.map(({ id }) => id));
    // What the answer no longer contains was removed while the connection was lost.
    const missing = before.filter((id) => !present.has(id));
    this.take([...loaded.threads, ...this.#early], new Set([...missing, ...this.#removed]));
  }
}

export function useComments(board: Id, own: () => Id): Comments {
  const known = new KnownComments();
  const { threads, people, readUntil, meet, receive } = known;
  return {
    threads: computed(() => threads.value),
    people: readonly(people),
    readUntil: readonly(readUntil),
    load: () => known.load(board),
    receive,
    meet,
    ...writingOf(board, known),
    ...changesOf(board, known),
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

function writingOf(board: Id, known: KnownComments): Pick<Comments, 'start' | 'reply' | 'edit'> {
  const newIds = createIds();
  return {
    start: async (anchor, body) => {
      const { first: id, second: comment, done } = newIds({ anchor, body });
      known.take([await routes.startThread(board, { id, comment, anchor, body })]);
      done();
      return id;
    },
    reply: async (thread, body) => {
      const { first: id, done } = newIds({ thread, body });
      known.take([await routes.reply(board, thread, { id, body })]);
      done();
    },
    edit: async (thread, comment, body) => {
      known.take([await routes.editComment(board, thread, comment, body)]);
    },
  };
}

function changesOf(
  board: Id,
  known: KnownComments,
): Pick<Comments, 'remove' | 'restore' | 'resolve'> {
  return {
    remove: async (id, comment) => {
      await routes.removeComment(board, id, comment);
      const thread = known.threads.value?.get(id);
      if (thread === undefined) return;
      const comments = thread.comments.map((entry) =>
        entry.id === comment ? { ...entry, body: null } : entry,
      );
      const rest = { ...thread, comments };
      if (writtenIn(rest).length > 0) known.take([rest]);
      else known.take([], new Set([id]));
    },
    restore: async (thread, comment) => {
      known.take([await routes.restoreComment(board, thread, comment)]);
    },
    resolve: async (thread, isResolved) => {
      known.take([await routes.resolveThread(board, thread, isResolved)]);
    },
  };
}

interface NewIds {
  readonly first: Id;
  readonly second: Id;
}

/** A repeated attempt keeps its ids, so that the server recognises it. Another text gets new ones. */
function createIds(): (content: unknown) => NewIds & { done: () => void } {
  const attempts = new Map<string, NewIds>();
  return (content) => {
    const wanted = JSON.stringify(content);
    const ids = attempts.get(wanted) ?? {
      first: crypto.randomUUID(),
      second: crypto.randomUUID(),
    };
    attempts.set(wanted, ids);
    return { ...ids, done: () => void attempts.delete(wanted) };
  };
}
