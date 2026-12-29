import { idSchema, type Id } from '@zukumi/model';
import { z } from 'zod';
import { keyFor } from './carried';

const sentenceSchema = z.object({
  /** Finds the same board again if the answer about it was lost. */
  key: idSchema,
  text: z.string(),
  anchor: z.int().min(0),
  head: z.int().min(0),
  /** With the name it was created under. */
  board: z.object({ id: idSchema, name: z.string() }).nullable(),
  /** The note that has the text. After that, only the name of the board is missing. */
  note: idSchema.nullable(),
});
export type KeptSentence = z.infer<typeof sentenceSchema>;

export const newSentence = (): KeptSentence => ({
  ...{ key: crypto.randomUUID(), text: '', anchor: 0, head: 0, board: null, note: null },
});

export function readSentence(person: Id): KeptSentence | null {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(keyFor(person)) ?? 'null');
    return sentenceSchema.safeParse(stored).data ?? null;
  } catch {
    // Without storage, or with something else in it, there is nothing to go on with.
    return null;
  }
}

export function keepSentence(person: Id, sentence: KeptSentence): void {
  try {
    sessionStorage.setItem(keyFor(person), JSON.stringify(sentence));
  } catch {
    // The page itself still has the text, only a reload would lose it.
  }
}

export function forgetSentence(person: Id): void {
  try {
    sessionStorage.removeItem(keyFor(person));
  } catch {
    // Nothing could be stored either.
  }
}

/** What the overview has to go on with. A board in the list brings its text back by itself. */
export function unfinishedSentence(person: Id, boards: readonly Id[]): KeptSentence | null {
  const kept = readSentence(person);
  if (kept?.note !== null || kept.text.trim() === '') return null;
  if (kept.board === null) return kept;
  if (boards.includes(kept.board.id)) return null;
  // That board is gone, so the text needs another one.
  return { ...kept, key: crypto.randomUUID(), board: null };
}
