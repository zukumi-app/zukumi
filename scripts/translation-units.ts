import { createHash } from 'node:crypto';
import type { TextsByKey } from '../apps/web/i18n/text-tree.ts';

/** One text to translate, for every place that uses it in the same sense. */
export interface Unit {
  /**
   * Follows from the text and its places. A place that gets the words of another one still has its former
   * translation, so the number changes with it.
   */
  readonly code: number;
  readonly text: string;
  readonly keys: readonly string[];
}

const [firstCode, codes] = [100_000, 900_000];

function codeOf(meaning: string, taken: ReadonlySet<number>): number {
  const code = firstCode + (createHash('sha256').update(meaning).digest().readUInt32BE(0) % codes);
  return taken.has(code) ? codeOf(`${meaning}#`, taken) : code;
}

/**
 * Puts the same texts together. A second language that has different words for them shows that they
 * mean different things.
 */
export function unitsOf(source: TextsByKey, second: TextsByKey): Unit[] {
  const senses = new Map<string, Map<string, string[]>>();
  for (const [key, text] of source) {
    const byWords = senses.get(text) ?? new Map<string, string[]>();
    const words = second.get(key) ?? '';
    byWords.set(words, [...(byWords.get(words) ?? []), key]);
    senses.set(text, byWords);
  }
  const taken = new Set<number>();
  return [...senses].flatMap(([text, byWords]) =>
    [...byWords.values()].map((keys) => {
      const code = codeOf([text, ...keys.toSorted()].join('\t'), taken);
      taken.add(code);
      return { code, text, keys };
    }),
  );
}

/** What a language has so far. The codes tell which wording of the source its texts belong to. */
export interface Progress {
  readonly texts: TextsByKey;
  /** Is missing for a language whose texts are written together with the source. */
  readonly codes: ReadonlySet<number> | null;
}

export function isCurrent({ code, keys }: Unit, { texts, codes: known }: Progress): boolean {
  return keys.every((key) => texts.has(key)) && (known?.has(code) ?? true);
}
