import {
  createListCounter,
  sizeWithShare,
  type AnyInk,
  type Mark,
  type ParagraphAttrs,
  type RichText,
  type TextDirection,
} from '@zukumi/model';
import type { TextRange } from './lines.ts';

/** All letters of the last one are equally wide. */
export type Face = 'regular' | 'bold' | 'italic' | 'bold_italic' | 'mono';
/** Faces with files of their own, which only a text that needs them loads. Bold comes with regular. */
export type LaterFace = 'italic' | 'mono';

/** Characters next to each other that look the same. */
export interface StyledRun extends TextRange {
  readonly face: Face;
  /** Null for the colour of the whole text. What it looks like depends on the ground. */
  readonly color: AnyInk | null;
  /** Of the size of the whole text. Not given for characters of that size. */
  readonly share?: number;
  readonly underline: boolean;
  readonly strike: boolean;
  readonly href: string | null;
  /** Where it begins in the text as people have written it. Not given if they see that one. */
  readonly written?: number;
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
  /** Whether it belongs to the item of a list above it, so that nothing stands before it. */
  readonly goesOn?: true;
}

type Look = Omit<StyledRun, 'start' | 'end'>;

/** Size of characters in a text whose own size is given. */
export function sizeOfRun({ share }: Pick<StyledRun, 'share'>, fontSize: number): number {
  return sizeWithShare(fontSize, share ?? null);
}

/** A paragraph in one look, for texts that are only characters. */
export function plainParagraph(text: string): StyledParagraph {
  const runs = text === '' ? [] : [{ start: 0, end: text.length, ...lookOf() }];
  return { text, runs, list: null, direction: null, number: null };
}

/** The paragraphs of a text with everything that matters for breaking and drawing its lines. */
export function styledParagraphs({ content }: RichText): StyledParagraph[] {
  const count = createListCounter();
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

/** The same line as part of a program, where words only differ by their colour. */
export function inMono(paragraph: StyledParagraph): StyledParagraph {
  return { ...paragraph, runs: paragraph.runs.map((run) => ({ ...run, face: 'mono' })) };
}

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
  const size = marks.find((mark) => mark.type === 'size');
  return {
    face: faceOf(has('bold'), has('italic')),
    color: color?.attrs.color ?? null,
    ...(size !== undefined && { share: size.attrs.share }),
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
    a.share === b.share &&
    a.underline === b.underline &&
    a.strike === b.strike &&
    a.href === b.href
  );
}
