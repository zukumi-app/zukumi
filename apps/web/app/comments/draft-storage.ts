import { idSchema, type Id } from '@zukumi/model';
import { commentBodySchema } from '@zukumi/model/service';
import { z } from 'zod';
import type { CommentDraft } from './comment-draft';

export type KeptDrafts = ReadonlyMap<string, CommentDraft>;

/** Where begun comments of one person on one board survive a reload of the page. */
export interface DraftStorage {
  read: () => KeptDrafts;
  /** Whether anything is stored, even an empty list. Signing out leaves nothing. */
  isThere: () => boolean;
  /** Answers whether they will survive it. */
  write: (drafts: KeptDrafts) => boolean;
}

const draftsSchema = z.array(
  z.tuple([
    z.string(),
    z.object({
      text: z.string(),
      mentions: z.array(z.object({ start: z.int(), end: z.int(), person: idSchema })),
      attempt: z
        .object({ content: z.string(), thread: idSchema, comment: idSchema })
        .exactOptional(),
      from: commentBodySchema.exactOptional(),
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
    isThere: () => {
      try {
        return sessionStorage.getItem(key) !== null;
      } catch {
        // Without storage there is nothing.
        return false;
      }
    },
    write: (drafts) => {
      try {
        // An empty list stays, because a missing one means that the person has signed out.
        sessionStorage.setItem(key, JSON.stringify([...drafts]));
        return true;
      } catch {
        // The page itself still has the text, only a reload would lose it.
        return false;
      }
    },
  };
}
