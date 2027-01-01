import { broaderCodes } from '../apps/web/i18n/language-codes.ts';

/** How a language is written, as far as a machine can check it. */
interface Writing {
  /** Letters that belong to it, besides names in Latin letters. */
  readonly letters: RegExp;
  /** Each opening mark is followed by its closing one. */
  readonly quotes: string;
}

const latin = /\p{Script=Latin}/u;
const writings: Readonly<Record<string, Writing>> = {
  ar: { letters: /\p{Script_Extensions=Arabic}/u, quotes: '«»“”' },
  de: { letters: latin, quotes: '„“‚‘' },
  es: { letters: latin, quotes: '«»“”' },
  fr: { letters: latin, quotes: '«»“”' },
  hi: { letters: /\p{Script=Devanagari}/u, quotes: '“”‘’' },
  it: { letters: latin, quotes: '«»“”' },
  ja: {
    letters: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u,
    quotes: '「」『』',
  },
  pt: { letters: latin, quotes: '“”‘’«»' },
  ru: { letters: /\p{Script=Cyrillic}/u, quotes: '«»„“' },
  'zh-Hans': { letters: /\p{Script=Han}/u, quotes: '“”‘’《》' },
};

const anyLetter = /\p{L}/gu;
const wide =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u{3000}-\u{303f}\u{ff00}-\u{ff60}]/u;
const measures = new Set(['cm', 'mm', 'px', 'pt', 'ms']);

/** In letters of usual width, however many characters each of them needs. */
export function visibleLength(text: string): number {
  return [...new Intl.Segmenter().segment(text)].reduce(
    (length, { segment }) => length + (wide.test(segment) ? 2 : 1),
    0,
  );
}

/**
 * Lists what a careful reader of the language would stumble over in one form of a text. Without a
 * source, as for a form for nothing at all, only the text itself counts.
 */
export function findSlips(source: string | null, text: string, language: string): string[] {
  const writing = [language, ...broaderCodes(language)].map((code) => writings[code]).find(Boolean);
  const isSameEnd = source === null || endingOf(source) === endingOf(text);
  return [
    ...findSpaces(text, language),
    ...(isSameEnd ? [] : ['ends with another mark than the source']),
    ...(writing === undefined
      ? []
      : [...findQuotes(text, writing), ...findLetters(source, text, writing)]),
  ];
}

type Pattern = readonly [finding: string, pattern: RegExp];

const twoSpaces: Pattern = ['two spaces in a row', /\s{2}/u];
const spaceBeforeMark: Pattern = ['space before a mark', /\s[,.;:!?،؛؟。，](?=\s|$)/u];
const spaceBetweenWords: Pattern = [
  'space between words',
  /[\p{Script=Han}\u{3041}-\u{30FF}] [\p{Script=Han}\u{3041}-\u{30FF}]/u,
];
const frenchMarks: Pattern = [
  'no space that keeps a mark with its word',
  /[^\u{a0}\u{202f}\d][;!?:](?=\s|$)| [;!?:»]|« /u,
];

function findSpaces(text: string, language: string): string[] {
  const patterns = [
    twoSpaces,
    language === 'fr' ? frenchMarks : spaceBeforeMark,
    ...(/^(?:ja|zh)/.test(language) ? [spaceBetweenWords] : []),
  ];
  return patterns.filter(([, pattern]) => pattern.test(text)).map(([finding]) => finding);
}

const endings: Readonly<Record<string, string>> = {
  '。': '.',
  '।': '.',
  '！': '!',
  '？': '?',
  '؟': '?',
  '：': ':',
};

function endingOf(text: string): string {
  const last = text.replace(/[\s»”“"’)）」』]+$/u, '').at(-1) ?? '';
  const mark = endings[last] ?? last;
  return /[.!?:…]/.test(mark) ? mark : '';
}

function findQuotes(text: string, { quotes }: Writing): string[] {
  const opening = quotes.replaceAll(/(.)./g, '$1');
  const foreign = new Set<string>();
  // The curved apostrophe is no quote.
  for (const [, before = '', mark = ''] of text.matchAll(/(^|.)(["'«»“”„‚‘「」『』《》])/gu)) {
    // A space that keeps the mark with its word stands before a closing one.
    const isAtStart = /^[ (]?$/.test(before);
    if (!(isAtStart ? opening : quotes).includes(mark)) foreign.add(mark);
  }
  return [...foreign].map((mark) => `${mark} is not used here, but ${quotes}`);
}

/** Leaves out what stays as it is in every language: placeholders, addresses and file names. */
function wordsOf(text: string): string[] {
  return text
    .replaceAll(/\{[^}]*\}/g, ' ')
    .split(/\s+/)
    .filter((word) => !/\w[@./]\w/.test(word));
}

function findLetters(source: string | null, text: string, { letters }: Writing): string[] {
  const words = wordsOf(text);
  const foreign = words.filter((word) =>
    (word.match(anyLetter) ?? []).some((sign) => !letters.test(sign) && !latin.test(sign)),
  );
  if (letters === latin) return foreign.map(notOfThisLanguage);
  const small = words
    .flatMap((word) => word.match(/(?<![A-Za-z])[a-z]{2,}/g) ?? [])
    .filter((word) => !measures.has(word));
  const mixed = words.filter((word) =>
    /\p{Script=Cyrillic}[a-z]|[a-z]\p{Script=Cyrillic}/iu.test(word),
  );
  const isLeft = text === source && words.some((word) => /^(?!Zukumi)[A-Z][a-z]+$/.test(word));
  return [
    ...new Set([...foreign, ...small, ...mixed].map(notOfThisLanguage)),
    ...(isLeft ? ['still in English'] : []),
  ];
}

function notOfThisLanguage(word: string): string {
  return `"${word}" is not written in this language`;
}
