import { directionOf, graphemes, hasPicture, hasRightToLeft } from './characters.ts';
import type { TextDirection } from '@zukumi/model';
import type { TextMeasure } from './measure.ts';
import { sizeOfRun, type StyledParagraph, type StyledRun } from './styled.ts';
import type { SplitWord, WordBreak } from './word-breaks.ts';

/**
 * How far a line break may go: between words, within words, or between any two characters. With
 * `characters` each of them has to fit into a line, otherwise the text does not fit at all.
 */
export type Breaking = 'words' | 'syllables' | 'characters' | 'anywhere';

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

export function prepareParagraph({ text, runs, direction: chosen }: StyledParagraph): Paragraph {
  const direction = chosen ?? directionOf(text);
  // Mixed directions reorder what is visible, so pictures are no parts of such a paragraph.
  const pictures = direction === 'rtl' || hasRightToLeft(text) ? [] : picturesIn(text);
  return {
    text,
    parts: divided(runs, pictures),
    direction,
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
  const last = parts.at(-1)?.look;
  const hyphen = line.hyphen
    ? measure.width('-', sizeOfRun(last ?? {}, fontSize), last?.face ?? 'regular')
    : 0;
  return parts.reduce((width, { start, end, look, isPicture }) => {
    const size = sizeOfRun(look, fontSize);
    if (isPicture) return width + pictureWidth(size);
    return width + measure.width(paragraph.text.slice(start, end), size, look.face);
  }, hyphen);
}

/** Size of the largest characters in a line, never less than that of the text. */
export function largestIn(
  paragraph: Paragraph,
  { start, next }: LineRange,
  fontSize: number,
): number {
  const sizes = partsOf(paragraph, { start, end: next }).map(({ look }) =>
    sizeOfRun(look, fontSize),
  );
  return Math.max(fontSize, ...sizes);
}

type Fits = (line: Omit<LineRange, 'next'>) => boolean;

/** How a text may break, and what measures its lines. */
export interface BreakTools {
  readonly breaking: Breaking;
  readonly ruler: Ruler;
  readonly splitWord: SplitWord;
}

/**
 * Fills lines one after the other. A word is only divided if it does not fit into a line of its
 * own, and then it starts a new line. Returns null if a word needs more than `breaking` allows.
 */
export function breakLines(
  paragraph: Paragraph,
  maxWidth: number,
  tools: BreakTools,
): LineRange[] | null {
  const fits: Fits = (line) => widthOf(paragraph, line, tools.ruler) <= maxWidth;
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
    const pieces = piecesOf(paragraph, word, fits, tools);
    if (pieces === null) return null;
    lines.push(...pieces.slice(0, -1));
    current = pieces.at(-1) ?? null;
  }
  if (current !== null) lines.push(current);
  return lines;
}

/** A word that is longer than a line, with the ends of all of its characters. */
interface LongWord {
  readonly end: number;
  readonly characters: readonly number[];
  /** Whether none of its characters may be wider than a line. */
  readonly mustFit: boolean;
}

/** Null if the word may not break, or if a character has to fit and is wider than a line. */
function piecesOf(
  paragraph: Paragraph,
  word: LineRange,
  fits: Fits,
  tools: BreakTools,
): LineRange[] | null {
  return tools.breaking === 'words' ? null : divideWord(paragraph, word, fits, tools);
}

function divideWord(
  paragraph: Paragraph,
  word: LineRange,
  fits: Fits,
  { breaking, splitWord }: BreakTools,
): LineRange[] | null {
  const anywhere = breaking !== 'syllables';
  const breaks = breaksWithin(paragraph.text, word, splitWord);
  const characters = endsOfCharacters(paragraph.text, word);
  const long: LongWord = { end: word.end, characters, mustFit: breaking === 'characters' };
  const pieces: LineRange[] = [];
  let start = word.start;
  let character = 0;
  let firstBreak = 0;
  for (;;) {
    const reached = furthestEnd(long, start, character, fits);
    if (isTooWideAlone(long, { start, end: reached }, character, fits)) return null;
    const isRest = reached === word.end;
    if (isRest && (anywhere || fits({ start, end: reached, hyphen: false }))) break;
    const possible = breaksUpTo(breaks.slice(firstBreak), { start, end: reached }, fits);
    const chosen = bestOf(possible, anywhere);
    if (chosen === undefined && !anywhere) return null;
    const end = chosen?.offset ?? reached;
    pieces.push({ start, end, next: end, hyphen: chosen !== undefined });
    start = end;
    character = characters.findIndex((offset) => offset > end);
    firstBreak = firstBehind(breaks, end);
  }
  return [...pieces, { ...word, start }];
}

/** Only a single character can be too wide, because every further one was measured before. */
function isTooWideAlone(word: LongWord, piece: TextRange, first: number, fits: Fits): boolean {
  const isAlone = piece.end === word.characters[first];
  return word.mustFit && isAlone && !fits({ ...piece, hyphen: false });
}

/**
 * Nothing behind the first piece that is too long is measured. A text without any spaces would
 * otherwise take minutes. Joined letters can get narrower with one more, then a line ends early.
 */
function furthestEnd(word: LongWord, start: number, first: number, fits: Fits): number {
  let character = first;
  let end = word.characters[character] ?? word.end;
  while (end < word.end) {
    const next = word.characters[character + 1] ?? word.end;
    if (!fits({ start, end: next, hyphen: false })) break;
    character += 1;
    end = next;
  }
  return end;
}

function breaksUpTo(
  breaks: readonly WordBreak[],
  { start, end }: TextRange,
  fits: Fits,
): WordBreak[] {
  const possible: WordBreak[] = [];
  for (const place of breaks) {
    if (place.offset > end || !fits({ start, end: place.offset, hyphen: true })) break;
    possible.push(place);
  }
  return possible;
}

/** A poor one only counts if the word may break anywhere. */
function bestOf(breaks: readonly WordBreak[], anywhere: boolean): WordBreak | undefined {
  const good = breaks.findLast(({ joint }) => joint) ?? breaks.findLast(({ poor }) => !poor);
  return good ?? (anywhere ? breaks.at(-1) : undefined);
}

/** Position of the first break behind a place, one beyond all of them without any. */
function firstBehind(breaks: readonly WordBreak[], place: number): number {
  const index = breaks.findIndex(({ offset }) => offset > place);
  return index === -1 ? breaks.length : index;
}

function endsOfCharacters(text: string, word: TextRange): number[] {
  const ends: number[] = [];
  let end = word.start;
  for (const grapheme of graphemes(text.slice(word.start, word.end))) {
    end += grapheme.length;
    ends.push(end);
  }
  return ends;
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
