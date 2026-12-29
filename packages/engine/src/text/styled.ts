import type { InkColor, Mark, ParagraphAttrs, RichText, TextDirection } from '@zukumi/model';
import type { TextRange } from './lines.ts';
import { range } from '../range.ts';

export type Face = 'regular' | 'bold' | 'italic' | 'bold_italic';

/** Characters next to each other that look the same. */
export interface StyledRun extends TextRange {
  readonly face: Face;
  /** Null for the colour of the whole text. What it looks like depends on the ground. */
  readonly color: InkColor | null;
  readonly underline: boolean;
  readonly strike: boolean;
  readonly href: string | null;
}

export interface StyledParagraph {
  readonly text: string;
  /** Without gaps from the first to the last character. */
  readonly runs: readonly StyledRun[];
  readonly list: ParagraphAttrs | null;
  /** Null if the first letter decides. */
  readonly direction: TextDirection | null;
  /** Place in a numbered list, counted from one. */
  readonly number: number | null;
}

type Look = Omit<StyledRun, 'start' | 'end'>;

/** A paragraph in one look, for texts that are only characters. */
export function plainParagraph(text: string): StyledParagraph {
  const runs = text === '' ? [] : [{ start: 0, end: text.length, ...lookOf() }];
  return { text, runs, list: null, direction: null, number: null };
}

/** The paragraphs of a text with everything that matters for breaking and drawing its lines. */
export function styledParagraphs({ content }: RichText): StyledParagraph[] {
  const count = createCounter();
  return content.map(({ attrs, direction = null, content: nodes = [] }) => {
    const runs: StyledRun[] = [];
    let text = '';
    for (const node of nodes) {
      const start = text.length;
      text += node.text;
      addRun(runs, { start, end: text.length, ...lookOf(node.marks) });
    }
    return { text, runs, list: attrs ?? null, direction, number: count(attrs) };
  });
}

/** Italic letters are in files of their own. Bold ones come with the regular face. */
export function hasItalic(paragraphs: readonly StyledParagraph[]): boolean {
  return paragraphs.some(({ runs }) => runs.some(({ face }) => face.endsWith('italic')));
}

/** The same for the texts of an object as they are stored. */
export function containsItalic(
  texts: Readonly<Record<string, { readonly content: RichText }>>,
): boolean {
  return Object.values(texts).some(({ content }) => hasItalic(styledParagraphs(content)));
}

function lookOf(marks: readonly Mark[] = []): Look {
  const has = (type: Mark['type']): boolean => marks.some((mark) => mark.type === type);
  const color = marks.find((mark) => mark.type === 'color');
  const link = marks.find((mark) => mark.type === 'link');
  return {
    face: faceOf(has('bold'), has('italic')),
    color: color?.attrs.color ?? null,
    underline: has('underline'),
    strike: has('strike'),
    href: link?.attrs.href ?? null,
  };
}

function faceOf(isBold: boolean, isItalic: boolean): Face {
  if (isBold) return isItalic ? 'bold_italic' : 'bold';
  return isItalic ? 'italic' : 'regular';
}

/** Adds to the last run if both look the same, because browsers kern only within a run. */
function addRun(runs: StyledRun[], run: StyledRun): void {
  const last = runs.at(-1);
  if (run.start === run.end) return;
  if (last !== undefined && looksLike(last, run)) runs[runs.length - 1] = { ...last, end: run.end };
  else runs.push(run);
}

function looksLike(a: Look, b: Look): boolean {
  return (
    a.face === b.face &&
    a.color === b.color &&
    a.underline === b.underline &&
    a.strike === b.strike &&
    a.href === b.href
  );
}

/** Every level counts for itself. Anything else on the same or a higher level starts it anew. */
function createCounter(): (attrs: ParagraphAttrs | undefined) => number | null {
  let counts: number[] = [];
  return (attrs) => {
    if (attrs === undefined) {
      counts = [];
      return null;
    }
    const { list, level } = attrs;
    const number = list === 'number' ? (counts[level] ?? 0) + 1 : 0;
    counts = range(level + 1).map((index) => (index === level ? number : (counts[index] ?? 0)));
    return list === 'number' ? number : null;
  };
}
