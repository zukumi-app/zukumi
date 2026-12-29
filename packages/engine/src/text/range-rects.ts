import type { Rect } from '@zukumi/model';
import { hasRightToLeft } from './characters.ts';
import type { TextLayout, TextLine } from './layout.ts';
import type { TextRange } from './lines.ts';
import type { TextMeasure } from './measure.ts';

export interface ParagraphRange extends TextRange {
  readonly paragraph: number;
}

/**
 * Where some characters of a laid out text stand, one rectangle for every line they reach. The
 * origin is the top left corner of the text box.
 */
export function rangeRects(
  {
    paragraphs,
    layout,
    boxWidth,
  }: {
    readonly paragraphs: readonly string[];
    readonly layout: TextLayout;
    readonly boxWidth: number;
  },
  characters: ParagraphRange,
  measure: TextMeasure,
): Rect[] {
  const text = paragraphs[characters.paragraph] ?? '';
  // Such lines are drawn in one piece, and only the browser knows where in it a character stands.
  const isMixed = hasRightToLeft(text);
  const { fontSize, lineHeight, offsetTop, lines } = layout;
  const widthIn = ({ parts }: TextLine, start: number, end: number): number =>
    parts.reduce((sum, part) => {
      const [from, to] = [Math.max(part.start, start), Math.min(part.end, end)];
      if (from >= to) return sum;
      if (part.isPicture) return sum + part.width;
      return sum + measure.width(text.slice(from, to), fontSize, part.look.face);
    }, 0);

  return lines.flatMap((line, index) => {
    if (line.paragraph !== characters.paragraph) return [];
    const [start, end] = [
      Math.max(line.start, characters.start),
      Math.min(line.end, characters.end),
    ];
    if (start >= end) return [];
    const place = { y: offsetTop + index * lineHeight, height: lineHeight };
    if (isMixed || line.direction === 'rtl') {
      const x = line.direction === 'rtl' ? boxWidth - line.inset - line.width : line.inset;
      return { ...place, x, width: line.width };
    }
    const x = line.inset + widthIn(line, line.start, start);
    return { ...place, x, width: widthIn(line, start, end) };
  });
}
