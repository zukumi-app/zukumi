import { idSchema, type BoardObject, type Id, without } from '@zukumi/model';
import { z } from 'zod';

const begunSchema = z.array(
  z.object({
    object: idSchema,
    field: z.string(),
    text: z.string(),
    /** What the object is made of if it is not on the board yet, otherwise `null`. */
    draft: z.object({ kind: z.string(), props: z.record(z.string(), z.unknown()) }).nullable(),
  }),
);
export type BegunText = z.infer<typeof begunSchema>[number];

/** Where first characters survive a reload that comes before the full field. */
export interface BegunStorage {
  read: () => readonly BegunText[];
  write: (texts: readonly BegunText[]) => void;
}

/** Belongs to the tab alone and goes with it. */
export function begunInTab(person: Id, board: Id): BegunStorage {
  const key = `zukumi-begun/${person}/${board}`;
  return {
    read: () => {
      try {
        return begunSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? '[]')).data ?? [];
      } catch {
        // Without storage, or with something else in it, there is nothing to go on with.
        return [];
      }
    },
    write: (texts) => {
      try {
        if (texts.length === 0) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, JSON.stringify(texts));
      } catch {
        // The page itself still has the text, only a reload would lose it.
      }
    },
  };
}

export function draftOf({ kind, props }: BoardObject): NonNullable<BegunText['draft']> {
  // The server names the author.
  const own = without({ author: null, ...props }, 'author');
  return { kind, props: own };
}
