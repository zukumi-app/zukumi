import type { Rect } from '@zukumi/model';
import { graphemes, hasRightToLeft } from './characters.ts';
import type { TextLayout, TextLine } from './layout.ts';
import type { TextRange } from './lines.ts';
import type { TextMeasure } from './measure.ts';
import { sizeOfRun } from './styled.ts';

export interface ParagraphRange extends TextRange {
  readonly paragraph: number;
}

/** Between two characters, or at an end of a paragraph. */
export interface WrittenPlace {
  readonly paragraph: number;
  /** How many characters of the paragraph stand before it. */
  readonly at: number;
}

/** Its origin is the top left corner of the text box. */
interface LaidOut {
  readonly paragraphs: readonly string[];
  readonly layout: TextLayout;
  readonly boxWidth: number;
}

/** Says how much room some characters of a line take. */
function widthsIn(
  text: string,
  { fontSize }: TextLayout,
  measure: TextMeasure,
): (line: TextLine, start: number, end: number) => number {
  return ({ parts }, start, end) =>
    parts.reduce((sum, part) => {
      const [from, to] = [Math.max(part.start, start), Math.min(part.end, end)];
      if (from >= to) return sum;
      if (part.isPicture) return sum + part.width;
      const size = sizeOfRun(part.look, fontSize);
      return sum + measure.width(text.slice(from, to), size, part.look.face);
    }, 0);
}

/** The character of a paragraph that begins closest to a place in one of its lines. */
export function characterAt(
  { paragraphs, layout }: LaidOut,
  line: TextLine,
  x: number,
  measure: TextMeasure,
): number {
  const text = paragraphs[line.paragraph] ?? '';
  // Only the browser knows where characters stand in such a line.
  if (hasRightToLeft(text) || line.direction === 'rtl') return line.start;
  const widthIn = widthsIn(text, layout, measure);
  let [character, before] = [line.start, line.inset];
  for (const { length } of graphemes(text.slice(line.start, line.end))) {
    const width = widthIn(line, character, character + length);
    if (x < before + width / 2) break;
    character += length;
    before += width;
  }
  return character;
}

/** Where some characters of a laid out text stand, one rectangle for every line they reach. */
export function rangeRects(
  { paragraphs, layout, boxWidth }: LaidOut,
  characters: ParagraphRange,
  measure: TextMeasure,
): Rect[] {
  const text = paragraphs[characters.paragraph] ?? '';
  // Such lines are drawn in one piece, and only the browser knows where in it a character stands.
  const isMixed = hasRightToLeft(text);
  const { offsetTop, lines } = layout;
  const widthIn = widthsIn(text, layout, measure);

  return lines.flatMap((line) => {
    if (line.paragraph !== characters.paragraph) return [];
    const [start, end] = [
      Math.max(line.start, characters.start),
      Math.min(line.end, characters.end),
    ];
    if (start >= end) return [];
    const place = { y: offsetTop + line.top, height: line.height };
    if (isMixed || line.direction === 'rtl') {
      const x = line.direction === 'rtl' ? boxWidth - line.inset - line.width : line.inset;
      return { ...place, x, width: line.width };
    }
    const x = line.inset + widthIn(line, line.start, start);
    return { ...place, x, width: widthIn(line, start, end) };
  });
}
