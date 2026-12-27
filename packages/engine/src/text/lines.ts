import {
  directionOf,
  graphemes,
  hasPicture,
  hasRightToLeft,
  type TextDirection,
} from './characters.ts';
import type { TextMeasure } from './measure.ts';
import type { StyledParagraph, StyledRun } from './styled.ts';
import type { SplitWord, WordBreak } from './word-breaks.ts';

/** How far a line break may go: between words, within words, or between any two characters. */
export type Breaking = 'words' | 'syllables' | 'anywhere';

export interface TextRange {
  /** UTF-16 offsets within the paragraph. */
  readonly start: number;
  readonly end: number;
}

export interface LineRange extends TextRange {
  /** Start of the next line; spaces between `end` and here are not visible. */
  readonly next: number;
  readonly hyphen: boolean;
}

/** A piece of a line that is measured and drawn at once. */
export interface LinePart extends TextRange {
  readonly look: StyledRun;
  readonly isPicture: boolean;
}

export interface Paragraph {
  readonly text: string;
  /** Without gaps. Pictures take the same room in every browser. */
  readonly parts: readonly LinePart[];
  readonly direction: TextDirection;
  readonly words: readonly LineRange[];
}

/** Pictures differ in width between systems. A fixed width in em keeps line breaks the same. */
const PICTURE_WIDTH = 1.25;

const BREAKING_SPACE = '[ \\t\\u1680\\u2000-\\u2006\\u2008-\\u200B\\u205F\\u3000]';
/** After spaces, and after a hyphen or dash that follows at least two letters. */
const WORD_END = new RegExp(
  `${BREAKING_SPACE}+|(?<=[\\p{L}\\p{M}\\p{N}]{2}[-\\u2010\\u2013\\u2014])(?=[\\p{L}\\p{N}])`,
  'gu',
);
/** A hyphen in a web or e-mail address would look like a part of it. */
const ADDRESS = /:\/\/|@|^www\./;
const LETTERS = /[\p{L}\p{M}]+/gu;

export function prepareParagraph({ text, runs }: StyledParagraph): Paragraph {
  // Mixed directions reorder what is visible, so pictures are no parts of such a paragraph.
  const pictures = hasRightToLeft(text) ? [] : picturesIn(text);
  return {
    text,
    parts: divided(runs, pictures),
    direction: directionOf(text),
    words: wordsOf(text),
  };
}

function picturesIn(text: string): TextRange[] {
  if (!hasPicture(text)) return [];
  const found: TextRange[] = [];
  let start = 0;
  for (const grapheme of graphemes(text)) {
    const end = start + grapheme.length;
    if (hasPicture(grapheme)) found.push({ start, end });
    start = end;
  }
  return found;
}

function wordsOf(text: string): LineRange[] {
  const words: LineRange[] = [];
  let start = 0;
  for (const match of text.matchAll(WORD_END)) {
    const next = match.index + match[0].length;
    words.push({ start, end: match.index, next, hyphen: false });
    start = next;
  }
  if (start < text.length || words.length === 0) {
    words.push({ start, end: text.length, next: text.length, hyphen: false });
  }
  return words;
}

export interface Ruler {
  readonly measure: TextMeasure;
  readonly fontSize: number;
}

export function pictureWidth(fontSize: number): number {
  return PICTURE_WIDTH * fontSize;
}

/** The parts within a range, which never divides a picture. */
export function partsOf({ parts }: Paragraph, { start, end }: TextRange): LinePart[] {
  const found: LinePart[] = [];
  for (let index = firstEndingAfter(parts, start); index < parts.length; index += 1) {
    const part = parts[index];
    if (part === undefined || part.start >= end) break;
    found.push({ ...part, start: Math.max(start, part.start), end: Math.min(end, part.end) });
  }
  return found;
}

/** Halves the parts again and again, because long texts ask for them very often. */
function firstEndingAfter(parts: readonly LinePart[], offset: number): number {
  let [low, high] = [0, parts.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((parts[middle]?.end ?? 0) > offset) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** Browsers shape and kern every look for itself, and pictures have a room of their own. */
function divided(runs: readonly StyledRun[], pictures: readonly TextRange[]): LinePart[] {
  const parts: LinePart[] = [];
  let index = 0;
  for (const look of runs) {
    let from = look.start;
    for (; index < pictures.length; index += 1) {
      const picture = pictures[index];
      if (picture === undefined || picture.end > look.end) break;
      // Its first half may belong to the look before, and then it is no picture any more.
      if (picture.start < from) continue;
      if (picture.start > from)
        parts.push({ start: from, end: picture.start, look, isPicture: false });
      parts.push({ ...picture, look, isPicture: true });
      from = picture.end;
    }
    if (from < look.end) parts.push({ start: from, end: look.end, look, isPicture: false });
  }
  return parts;
}

export function widthOf(paragraph: Paragraph, line: Omit<LineRange, 'next'>, ruler: Ruler): number {
  const { measure, fontSize } = ruler;
  const parts = partsOf(paragraph, line);
  const hyphen = line.hyphen
    ? measure.width('-', fontSize, parts.at(-1)?.look.face ?? 'regular')
    : 0;
  return parts.reduce(
    (width, { start, end, look, isPicture }) =>
      width +
      (isPicture
        ? pictureWidth(fontSize)
        : measure.width(paragraph.text.slice(start, end), fontSize, look.face)),
    hyphen,
  );
}

/**
 * Fills lines one after the other. A word is only divided if it does not fit into a line of its
 * own, and then it starts a new line. Returns null if a word needs more than `breaking` allows.
 */
export function breakLines(
  paragraph: Paragraph,
  maxWidth: number,
  breaking: Breaking,
  ruler: Ruler,
  splitWord: SplitWord,
): LineRange[] | null {
  const fits = (line: Omit<LineRange, 'next'>): boolean =>
    widthOf(paragraph, line, ruler) <= maxWidth;
  const lines: LineRange[] = [];
  let current: LineRange | null = null;

  for (const word of paragraph.words) {
    const extended: LineRange = { ...word, start: current?.start ?? word.start };
    if (fits(extended)) {
      current = extended;
      continue;
    }
    if (current !== null) lines.push(current);
    if (fits(word)) {
      current = word;
      continue;
    }
    const pieces =
      breaking === 'words'
        ? null
        : divideWord(paragraph, word, breaking === 'anywhere', fits, splitWord);
    if (pieces === null) return null;
    lines.push(...pieces.slice(0, -1));
    current = pieces.at(-1) ?? null;
  }
  if (current !== null) lines.push(current);
  return lines;
}

function divideWord(
  paragraph: Paragraph,
  word: LineRange,
  anywhere: boolean,
  fits: (line: Omit<LineRange, 'next'>) => boolean,
  splitWord: SplitWord,
): LineRange[] | null {
  const breaks = breaksWithin(paragraph.text, word, splitWord);
  const characters = endsOfCharacters(paragraph.text, word);
  const pieces: LineRange[] = [];
  let start = word.start;
  let character = 0;
  let firstBreak = 0;
  for (;;) {
    // Nothing behind the first piece that is too long is measured. A text without any spaces would
    // otherwise take minutes. Joined letters can get narrower with one more, then a line ends early.
    let end = characters[character] ?? word.end;
    while (end < word.end) {
      const next = characters[character + 1] ?? word.end;
      if (!fits({ start, end: next, hyphen: false })) break;
      character += 1;
      end = next;
    }
    if (end === word.end && (anywhere || fits({ start, end, hyphen: false }))) break;

    const possible: WordBreak[] = [];
    for (const place of breaks.slice(firstBreak)) {
      if (place.offset > end || !fits({ start, end: place.offset, hyphen: true })) break;
      possible.push(place);
    }
    const chosen =
      possible.findLast(({ joint }) => joint) ??
      possible.findLast(({ poor }) => !poor) ??
      (anywhere ? possible.at(-1) : undefined);
    if (chosen === undefined && !anywhere) return null;
    end = chosen?.offset ?? end;
    pieces.push({ start, end, next: end, hyphen: chosen !== undefined });
    start = end;
    character = characters.findIndex((offset) => offset > start);
    firstBreak = breaks.findIndex(({ offset }) => offset > start);
    if (firstBreak === -1) firstBreak = breaks.length;
  }
  return [...pieces, { ...word, start }];
}

function endsOfCharacters(text: string, word: TextRange): number[] {
  let end = word.start;
  return graphemes(text.slice(word.start, word.end)).map((grapheme) => (end += grapheme.length));
}

function breaksWithin(text: string, word: TextRange, splitWord: SplitWord): WordBreak[] {
  if (isInAddress(text, word)) return [];
  return Array.from(text.slice(word.start, word.end).matchAll(LETTERS)).flatMap((letters) =>
    splitWord(letters[0]).map((place) => ({
      ...place,
      offset: word.start + letters.index + place.offset,
    })),
  );
}

function isInAddress(text: string, word: TextRange): boolean {
  return Array.from(text.matchAll(/\S+/g)).some(
    ({ 0: characters, index }) =>
      index <= word.start && index + characters.length >= word.end && ADDRESS.test(characters),
  );
}
