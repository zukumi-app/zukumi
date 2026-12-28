import type { Id } from '@zukumi/model';
import type { Thread } from '@zukumi/model/service';
import { shallowRef, type Ref } from 'vue';
import { emptyDraft, joinDrafts, type CommentDraft } from './comment-draft';
import type { DraftStorage } from './draft-storage';
import { writtenIn } from './threads';

/** For the next new comment, wherever the person puts it. */
export const newKey = 'new';

/** What the person has written and not sent. It outlives the card it was written in and a reload. */
export interface Drafts {
  /** By thread for replies, by comment for changes. */
  readonly all: Readonly<Ref<ReadonlyMap<string, CommentDraft>>>;
  /** `null` forgets the text. */
  keep: (key: string, draft: CommentDraft | null) => void;
  /** Moves texts whose thread or comment is gone into the next new comment. Answers whether any was. */
  rescue: (threads: ReadonlyMap<Id, Thread>) => boolean;
}

export function useDrafts(storage: DraftStorage): Drafts {
  const all = shallowRef(storage.read());

  function keep(key: string, draft: CommentDraft | null): void {
    const next = new Map(all.value);
    if (draft === null) next.delete(key);
    else next.set(key, draft);
    all.value = next;
    storage.write(next);
  }

  return {
    all,
    keep,
    rescue: (threads) => {
      const known = new Set([
        newKey,
        ...[...threads.values()].flatMap((thread) => [
          thread.id,
          ...writtenIn(thread).map(({ id }) => id),
        ]),
      ]);
      const orphans = [...all.value].filter(([key]) => !known.has(key));
      for (const [key] of orphans) keep(key, null);
      const texts = orphans.map(([, draft]) => draft).filter(({ text }) => text.trim() !== '');
      if (texts.length === 0) return false;
      keep(newKey, [all.value.get(newKey) ?? emptyDraft, ...texts].reduce(joinDrafts));
      return true;
    },
  };
}
