import { idSchema, type Id } from '@zukumi/model';
import { z } from 'zod';
import type { CommentDraft } from './comment-draft';

export type KeptDrafts = ReadonlyMap<string, CommentDraft>;

/** Where begun comments of one person on one board survive a reload of the page. */
export interface DraftStorage {
  read: () => KeptDrafts;
  write: (drafts: KeptDrafts) => void;
}

const draftsSchema = z.array(
  z.tuple([
    z.string(),
    z.object({
      text: z.string(),
      mentions: z.array(z.object({ start: z.int(), end: z.int(), person: idSchema })),
    }),
  ]),
);

/** Belongs to the tab alone and goes with it. */
export function draftsInTab(person: Id, board: Id): DraftStorage {
  const key = `zukumi-comments/${person}/${board}`;
  return {
    read: () => {
      try {
        const kept = draftsSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? '[]'));
        return new Map(kept.data);
      } catch {
        // Without storage, or with something else in it, the person begins with empty fields.
        return new Map();
      }
    },
    write: (drafts) => {
      try {
        if (drafts.size === 0) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, JSON.stringify([...drafts]));
      } catch {
        // The page itself still has the text, only a reload would lose it.
      }
    },
  };
}
