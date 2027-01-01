import type { Id } from '@zukumi/model';
import type { Thread } from '@zukumi/model/service';
import { onScopeDispose, shallowRef, type Ref } from 'vue';
import {
  emptyDraft,
  joinDrafts,
  restAfter,
  type Attempt,
  type CommentDraft,
} from './comment-draft';
import type { DraftStorage, KeptDrafts } from './draft-storage';
import { writtenIn } from './threads';

/** For the next new comment, wherever the person puts it. */
export const newKey = 'new';

/** What the person has written and not sent. It outlives the card it was written in and a reload. */
export interface Drafts {
  /** By thread for replies, by comment for changes. */
  readonly all: Readonly<Ref<ReadonlyMap<string, CommentDraft>>>;
  /** `null` forgets the text. */
  keep: (key: string, draft: CommentDraft | null) => void;
  /** The same ids for the same content, until it has arrived or the person empties the field. */
  attempt: (key: string, content: unknown) => Attempt;
  /**
   * The server has this text. What was typed behind it goes on under the next key. With `null`, the
   * person is writing something else by now, of which nothing may be missing.
   */
  settle: (key: string, sent: CommentDraft, next: string | null) => void;
  /** Moves texts whose thread or comment is gone into the next new comment. Answers whether any was. */
  rescue: (threads: ReadonlyMap<Id, Thread>) => boolean;
}

/** Keeps the drafts of an open board. Is told once when a reload would lose them. */
export function useDrafts(storage: DraftStorage, notKept: () => void): Drafts {
  const all = shallowRef(storage.read());
  const { save, latest, isOver } = useKeeping(storage, all, notKept);

  function keep(key: string, draft: CommentDraft | null): void {
    const next = new Map(all.value);
    if (draft === null) next.delete(key);
    else next.set(key, { ...next.get(key), ...draft });
    save(next);
  }

  return {
    all,
    keep,
    attempt: (key, content) => {
      const draft = all.value.get(key);
      const wanted = JSON.stringify(content);
      if (draft?.attempt?.content === wanted) return draft.attempt;
      const ids = { thread: crypto.randomUUID(), comment: crypto.randomUUID() };
      const attempt = { content: wanted, ...ids };
      if (draft !== undefined) keep(key, { ...draft, attempt });
      return attempt;
    },
    settle: (key, sent, next) => {
      const left = new Map(latest());
      const now = left.get(key);
      if (now === undefined) return;
      const isElsewhere = next === null || isOver();
      const whole =
        now.text === sent.text ? emptyDraft : { text: now.text, mentions: now.mentions };
      const rest = isElsewhere ? whole : restAfter(sent, now);
      left.delete(key);
      if (rest.text !== '') left.set(isElsewhere ? key : next, rest);
      save(left);
    },
    rescue: (threads) => {
      const known = keysOf(threads);
      const orphans = [...all.value].filter(([key]) => !known.has(key));
      for (const [key] of orphans) keep(key, null);
      const texts = orphans
        .map(([, { text, mentions }]) => ({ text, mentions }))
        .filter(({ text }) => text.trim() !== '');
      if (texts.length === 0) return false;
      keep(newKey, [all.value.get(newKey) ?? emptyDraft, ...texts].reduce(joinDrafts));
      return true;
    },
  };
}

/** Everything a draft can belong to. */
function keysOf(threads: ReadonlyMap<Id, Thread>): ReadonlySet<string> {
  return new Set([
    newKey,
    ...[...threads.values()].flatMap((thread) => [
      thread.id,
      ...writtenIn(thread).map(({ id }) => id),
    ]),
  ]);
}

interface Keeping {
  save: (drafts: KeptDrafts) => void;
  /** Answers can still arrive after the board has closed. By then others may have changed the drafts. */
  latest: () => KeptDrafts;
  isOver: () => boolean;
}

function useKeeping(storage: DraftStorage, all: Ref<KeptDrafts>, notKept: () => void): Keeping {
  let isOver = false;
  let isForgotten = false;
  let isKept = true;
  let hasStored = storage.isThere();
  onScopeDispose(() => {
    isOver = true;
  }, true);

  return {
    isOver: () => isOver,
    latest: () => (isOver ? storage.read() : all.value),
    save: (drafts) => {
      all.value = drafts;
      // Removed: the person has signed out, and nothing may come back.
      isForgotten ||= hasStored && !storage.isThere();
      if (isForgotten) return;
      const wasKept = isKept;
      isKept = storage.write(drafts);
      hasStored ||= isKept;
      if (wasKept && !isKept) notKept();
    },
  };
}
