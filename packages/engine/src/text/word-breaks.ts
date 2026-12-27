// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- packages that import the engine need these types too
/// <reference path="./hyphen.d.ts" />
import type { Language } from '@zukumi/model';
import { graphemes } from './characters.ts';

/** Splits a word into the parts between which a hyphen is allowed. */
export type Hyphenate = (word: string) => string[];

export interface WordBreak {
  /** UTF-16 offset within the word. */
  readonly offset: number;
  /** Whether two parts of a compound meet here. */
  readonly joint: boolean;
  /** Reads badly, and is only better than a break without a hyphen. */
  readonly poor: boolean;
}

export type SplitWord = (word: string) => readonly WordBreak[];

const SOFT_HYPHEN = '\u00AD';

/** Every set needs a licence that has been checked, so not every language has one. */
const patterns: Readonly<Partial<Record<string, () => Promise<{ default: HyphenLanguage }>>>> = {
  en: () => import('hyphen/en'),
  de: () => import('hyphen/de'),
};

/**
 * Loads the dictionary patterns of one language. They are large, so nothing loads them up front.
 * Without patterns words break only at hyphens they already have.
 */
export async function loadHyphenate(language: Language): Promise<Hyphenate | null> {
  const load = patterns[language];
  if (load === undefined) return null;
  const { hyphenateSync } = (await load()).default;
  return (word) => hyphenateSync(word, { hyphenChar: SOFT_HYPHEN }).split(SOFT_HYPHEN);
}

export function createWordSplitter(language: Language, hyphenate: Hyphenate | null): SplitWord {
  if (hyphenate === null) return () => [];
  return (word) => {
    // Patterns only know composed letters, the text may contain decomposed ones.
    const letters = graphemes(word);
    const composed = letters.map((letter) => letter.normalize('NFC'));
    const parts = hyphenate(composed.join(''));
    const allowed = language === 'de' ? germanBreaks(parts) : parts.slice(1).map(() => plainBreak);

    const originalOffsets = new Map<number, number>();
    let composedOffset = 0;
    let originalOffset = 0;
    letters.forEach((letter, index) => {
      composedOffset += composed[index]?.length ?? 0;
      originalOffset += letter.length;
      originalOffsets.set(composedOffset, originalOffset);
    });

    const breaks: WordBreak[] = [];
    let partEnd = 0;
    allowed.forEach((kind, index) => {
      partEnd += parts[index]?.length ?? 0;
      const offset = originalOffsets.get(partEnd);
      if (offset !== undefined) breaks.push({ offset, ...kind });
    });
    return breaks;
  };
}

type BreakKind = Omit<WordBreak, 'offset'>;

const plainBreak: BreakKind = { joint: false, poor: false };

const UNSTRESSED_PREFIXES = new Set(['ver', 'ent', 'be', 'ge', 'er']);
/** Within a word these are mostly endings: "Nutzer", "Folge", "Farbe", "Bauer". */
const PREFIXES_AFTER_CONSONANT = new Set(['be', 'ge', 'er']);
const SHORTEST_FIRST_WORD = 4;
const ENDS_WITH_CONSONANT = /[bcdfghjklmnpqrstvwxzß]$/;
const ENDS_WITH_LINKING_S = /[bcdfghjklmnpqrtvwxzß]s$/;

/**
 * Patterns name every syllable, not the joints of a compound. Two signs reveal most joints: a
 * linking "s" before, or an unstressed prefix after. Directly after such a prefix a break is
 * poor, because "ver-sicherung" reads badly.
 */
function germanBreaks(parts: readonly string[]): BreakKind[] {
  const syllables = parts.map((part) => part.toLowerCase());
  const lettersBefore: number[] = [];
  let letters = 0;
  for (const syllable of syllables) {
    lettersBefore.push(letters);
    letters += syllable.length;
  }

  const startsWithPrefix = syllables.map((syllable, index) => {
    if (index === 0) return syllable === 'zer' || UNSTRESSED_PREFIXES.has(syllable);
    return (
      index < syllables.length - 1 &&
      UNSTRESSED_PREFIXES.has(syllable) &&
      (lettersBefore[index] ?? 0) >= SHORTEST_FIRST_WORD &&
      (!PREFIXES_AFTER_CONSONANT.has(syllable) ||
        ENDS_WITH_CONSONANT.test(syllables[index - 1] ?? ''))
    );
  });

  return syllables.slice(1).map((_, index) => {
    const afterLinkingS =
      (lettersBefore[index + 1] ?? 0) >= SHORTEST_FIRST_WORD &&
      ENDS_WITH_LINKING_S.test(syllables[index] ?? '');
    const poor = startsWithPrefix[index] === true;
    return { joint: !poor && (afterLinkingS || startsWithPrefix[index + 1] === true), poor };
  });
}
