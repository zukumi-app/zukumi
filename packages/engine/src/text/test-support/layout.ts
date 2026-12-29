import type { Mark } from '@zukumi/model';
import { graphemes } from '../characters.ts';
import {
  fixedSize,
  layoutText as layoutStyled,
  NOTE_ATTEMPTS,
  type TextBox,
  type TextLayout,
} from '../layout.ts';
import type { TextMeasure } from '../measure.ts';
import { type StyledParagraph, plainParagraph, styledParagraphs } from '../styled.ts';
import type { SplitWord } from '../word-breaks.ts';
import { range } from '../../range.ts';

/** Every character is half as wide as it is high, close to the average of the board font. */
function halfAsWideAsHigh(text: string, fontSize: number): number {
  return (graphemes(text).length * fontSize) / 2;
}

export const measure: TextMeasure = {
  width: halfAsWideAsHigh,
  advance: halfAsWideAsHigh,
  snap: (distance) => distance,
  baseline: (...[, lineHeight]) => lineHeight * 0.75,
  hasWholeBaselines: true,
  fontScale: 1,
  letterScale: 1,
  language: 'en',
};

export const wholeWords: SplitWord = () => [];

export function layoutText(texts: readonly string[], ...rest: LayoutOptions): TextLayout {
  return layoutStyled(texts.map(plainParagraph), ...rest);
}

type LayoutOptions = [box: TextBox, measure: TextMeasure, splitWord: SplitWord];

export const note: TextBox = { width: 168, height: 160, align: 'center', attempts: NOTE_ATTEMPTS };

export function box(changes: Partial<TextBox> = {}): TextBox {
  return { width: 100, height: null, align: 'start', attempts: fixedSize(10), ...changes };
}

export function linesOf(texts: readonly string[], layout: TextLayout): string[] {
  return layout.lines.map(
    ({ paragraph, start, end, hyphen }) =>
      (texts[paragraph] ?? '').slice(start, end) + (hyphen ? '-' : ''),
  );
}

export const wideBold: TextMeasure = {
  ...measure,
  width: (text, fontSize, face) =>
    measure.width(text, fontSize, face) * (face.startsWith('bold') ? 2 : 1),
};

export const LENGTH = 2_900;

export const bold: Mark[] = [{ type: 'bold' }];

export const styledWord = (letter: string, marksOf: (index: number) => Mark[]): StyledParagraph[] =>
  styledParagraphs({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: range(LENGTH).map((index) => ({
          type: 'text',
          text: letter,
          marks: marksOf(index),
        })),
      },
    ],
  });

const word = 'Holz';

export const list = (
  type: 'bullet' | 'number' | 'check',
  count: number,
  level = 0,
): StyledParagraph[] =>
  styledParagraphs({
    type: 'doc',
    content: range(count).map(() => ({
      type: 'paragraph',
      attrs: { list: type, level, ...(type === 'check' && { checked: true }) },
      content: [{ type: 'text', text: word }],
    })),
  });

export const wide = box({ width: 400, align: 'center' });
