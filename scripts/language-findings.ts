import type { OwnTexts } from '../apps/web/i18n/inheritance.ts';
import type { TextsByKey } from '../apps/web/i18n/text-tree.ts';
import { compareText } from './compare-text.ts';

/** Whether there are words in it that another language has other ones for. */
export function hasWords(text: string): boolean {
  return /\p{Ll}{2}/u.test(text.replaceAll(/\{[^}]*\}/g, ''));
}

/** Lists texts that are still English. Some have to be, such as names, so a list allows them. */
export function findUntranslated(
  source: TextsByKey,
  texts: TextsByKey,
  allowed: readonly string[],
): string[] {
  return [...texts].flatMap(([key, text]) =>
    text === source.get(key) && hasWords(text) && !allowed.includes(text)
      ? [`"${key}" is still in English: ${text}`]
      : [],
  );
}

const straySpellings = new RegExp(
  [
    '(?!(?:re|over)?siz|priz|seiz|capsiz)\\w+[iy]z(?:e|es|ed|er|ers|ing|ations?)',
    '(?:color|favor|behavior|neighbor|honor|center|gray)\\w*',
    '(?:cancel|label|travel|model)(?:ed|ing)',
    'emails?',
  ]
    .map((word) => `\\b${word}\\b`)
    .join('|'),
  'giu',
);

/** Lists spellings the source does not use: it is in British English and writes "e-mail". */
export function findStraySpellings(source: TextsByKey): string[] {
  return [...source].flatMap(([key, text]) =>
    (text.replaceAll(/\{[^}]*\}/g, '').match(straySpellings) ?? []).map(
      (word) => `"${key}" is spelled differently elsewhere: ${word}`,
    ),
  );
}

/** Checks a language that only holds what differs from the one it inherits from. */
export function findDeviationFaults(
  source: TextsByKey,
  inherited: TextsByKey,
  { code, texts }: OwnTexts,
): string[] {
  return [...texts]
    .flatMap(([key, text]) => {
      if (!source.has(key)) return [`surplus key "${key}"`];
      if (text === inherited.get(key)) return [`"${key}" says the same as without it`];
      return compareText(key, source.get(key), text, code);
    })
    .map((finding) => `${code}: ${finding}`);
}
