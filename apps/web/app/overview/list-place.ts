import { z } from 'zod';

const placeSchema = z.object({
  /** How many pages of the list were there. */
  pages: z.int().min(1).max(100),
  /** How far the page was scrolled. */
  top: z.number().min(0),
  /** The first other board in sight, and how far it was from the upper edge of the window. */
  neighbour: z.object({ board: z.string(), top: z.number() }).nullable(),
});
const stateSchema = z.object({ listPlace: placeSchema });

export type ListPlace = z.infer<typeof placeSchema>;

/** Where somebody was in a list, as the entry in the history of the browser knows it. */
export function readListPlace(state: unknown): ListPlace | null {
  return stateSchema.safeParse(state).data?.listPlace ?? null;
}

/** Leaves everything else in the entry as it is. `null` takes an older place out of it. */
export function withListPlace(state: unknown, listPlace: ListPlace | null): object {
  return { ...(typeof state === 'object' ? state : null), listPlace };
}

/** Going back or forward has already switched to another entry, which has a place of its own. */
export function isEntryOf(state: unknown, path: string): boolean {
  return z.object({ current: z.literal(path) }).safeParse(state).success;
}
