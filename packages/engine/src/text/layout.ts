import type { TextDirection } from './characters.ts';
import {
  breakLines,
  type Breaking,
  type BreakTools,
  pictureWidth,
  type LinePart,
  type LineRange,
  type Paragraph,
  partsOf,
  prepareParagraph,
  type Ruler,
  type TextRange,
  widthOf,
} from './lines.ts';
import { type ListMarker, type ListPlace, placeLists } from './lists.ts';
import { lineHeightOf, type TextMeasure } from './measure.ts';
import type { StyledParagraph } from './styled.ts';
import type { SplitWord } from './word-breaks.ts';

export type TextAlign = 'start' | 'center' | 'end';
export type VerticalAlign = 'top' | 'middle' | 'bottom';

export interface TextBox {
  readonly width: number;
  /** Null if the box grows with its text. */
  readonly height: number | null;
  readonly align: TextAlign;
  /** In the middle, unless a person has chosen something else. */
  readonly verticalAlign?: VerticalAlign;
  /** For a box nobody sees: a list stands in its middle as a whole, not at its side. */
  readonly centersLists?: boolean;
  /** Tried in order until the text fits. The last one applies if none does. */
  readonly attempts: readonly FitAttempt[];
}

export interface FitAttempt {
  readonly fontSize: number;
  readonly breaking: Breaking;
}

export interface TextLine extends LineRange {
  readonly paragraph: number;
  readonly direction: TextDirection;
  readonly width: number;
  /** Distance from the side where the paragraph starts reading: left, or right for Arabic. */
  readonly inset: number;
  readonly pictures: readonly PictureSlot[];
  /** In reading order, with the spaces that are not visible at the end of the line. */
  readonly parts: readonly PlacedPart[];
  /** Only in the first line of an item of a list. */
  readonly marker: ListMarker | null;
}

export interface PlacedPart extends LinePart {
  /** Free room on both sides, only around pictures. */
  readonly inset: number;
  /** Room in the line, without the spaces at its end. */
  readonly width: number;
}

export interface PictureSlot extends TextRange {
  /** Free room on both sides of the picture. Negative if the picture is wider than its slot. */
  readonly inset: number;
}

export interface TextLayout {
  readonly fontSize: number;
  readonly lineHeight: number;
  /** Space above the first line. */
  readonly offsetTop: number;
  readonly lines: readonly TextLine[];
  /** Widest line. */
  readonly width: number;
  readonly overflows: boolean;
}

/** All of a short text in one look, for a line that is put together by hand. */
export function singlePart({ runs }: StyledParagraph, width: number): PlacedPart[] {
  return runs.slice(0, 1).map((look) => {
    const { start, end } = look;
    return { start, end, look, isPicture: false, inset: 0, width };
  });
}

const NOTE_SIZES = [72, 60, 48, 40, 34, 28, 24, 20, 18, 16, 14, 12];
const SMALLEST_SIZE_FOR_WHOLE_WORDS = 20;
const smallerSizes = NOTE_SIZES.filter((size) => size <= SMALLEST_SIZE_FOR_WHOLE_WORDS);

/** Large and whole first, then divided words, then smaller, and hard breaks only if nothing else helps. */
export const NOTE_ATTEMPTS: readonly FitAttempt[] = [
  ...NOTE_SIZES.filter((size) => size >= SMALLEST_SIZE_FOR_WHOLE_WORDS).map(
    (fontSize): FitAttempt => ({ fontSize, breaking: 'words' }),
  ),
  ...smallerSizes.map((fontSize): FitAttempt => ({ fontSize, breaking: 'syllables' })),
  ...smallerSizes.map((fontSize): FitAttempt => ({ fontSize, breaking: 'anywhere' })),
];

/** The same, but never larger than this. Then the words stay whole for as long as before. */
export function attemptsUpTo(limit: number | null): readonly FitAttempt[] {
  if (limit === null) return NOTE_ATTEMPTS;
  return NOTE_ATTEMPTS.map(({ fontSize, breaking }) => ({
    fontSize: Math.min(fontSize, limit),
    breaking,
  })).filter(
    ({ fontSize, breaking }, index, all) =>
      all[index - 1]?.fontSize !== fontSize || all[index - 1]?.breaking !== breaking,
  );
}

export function fixedSize(fontSize: number): readonly FitAttempt[] {
  return [{ fontSize, breaking: 'anywhere' }];
}

export function layoutText(
  styled: readonly StyledParagraph[],
  box: TextBox,
  measure: TextMeasure,
  splitWord: SplitWord,
): TextLayout {
  const paragraphs = styled.map(prepareParagraph);
  let smallest: { ruler: Ruler; lists: ListPlace[]; lines: LineRange[][] } | null = null;
  for (const { fontSize, breaking } of box.attempts) {
    const ruler = { measure, fontSize };
    const lists = placeLists(styled, fontSize, measure);
    const widths = lists.map(({ indent }) => box.width - indent);
    const lines = breakAll(paragraphs, widths, { breaking, ruler, splitWord });
    if (lines === null) continue;
    if (box.height === null || lines.flat().length * lineHeightOf(fontSize) <= box.height) {
      return place(paragraphs, lists, lines, { box, ruler, overflows: false });
    }
    smallest = { ruler, lists, lines };
  }
  if (smallest === null) throw new Error('The last attempt must be able to break anywhere.');
  const { ruler, lists, lines } = smallest;
  return place(paragraphs, lists, lines, { box, ruler, overflows: true });
}

function breakAll(
  paragraphs: readonly Paragraph[],
  widths: readonly number[],
  tools: BreakTools,
): LineRange[][] | null {
  const all: LineRange[][] = [];
  for (const [index, paragraph] of paragraphs.entries()) {
    const lines = breakLines(paragraph, widths[index] ?? 0, tools);
    if (lines === null) return null;
    all.push(lines);
  }
  return all;
}

const FREE_ROOM_BEFORE: Readonly<Record<TextAlign, number>> = { start: 0, center: 0.5, end: 1 };
const FREE_ROOM_ABOVE: Readonly<Record<VerticalAlign, number>> = { top: 0, middle: 0.5, bottom: 1 };

/**
 * The same layout with every line on whole device pixels. Otherwise the browser moves lines in the
 * document there by its own rules, away from where the canvas draws them.
 */
export function onPixelGrid(layout: TextLayout, pixelRatio: number): TextLayout {
  const snap = (distance: number): number => Math.round(distance * pixelRatio) / pixelRatio;
  return { ...layout, lineHeight: snap(layout.lineHeight), offsetTop: snap(layout.offsetTop) };
}

function place(
  paragraphs: readonly Paragraph[],
  lists: readonly ListPlace[],
  linesByParagraph: readonly (readonly LineRange[])[],
  {
    box,
    ruler,
    overflows,
  }: { readonly box: TextBox; readonly ruler: Ruler; readonly overflows: boolean },
): TextLayout {
  // Markers have to stand below each other, which only works at one side.
  const hasList = lists.some(({ marker }) => marker !== null);
  const align = hasList ? 'start' : box.align;
  const widthsByParagraph = paragraphs.map((paragraph, index) =>
    (linesByParagraph[index] ?? []).map((line) => widthOf(paragraph, line, ruler)),
  );
  const widest = Math.max(
    ...widthsByParagraph.map((widths, index) => Math.max(...widths) + (lists[index]?.indent ?? 0)),
  );
  const aside =
    hasList && box.centersLists === true ? ruler.measure.snap((box.width - widest) / 2) : 0;
  const lines = paragraphs.flatMap((paragraph, index) => {
    const { indent, marker } = lists[index] ?? { indent: 0, marker: null };
    return (linesByParagraph[index] ?? []).map((line, row): TextLine => {
      const width = widthsByParagraph[index]?.[row] ?? 0;
      const room = box.width - indent - width;
      const parts = placeParts(paragraph, line, ruler);
      return {
        ...line,
        paragraph: index,
        direction: paragraph.direction,
        width,
        inset: aside + indent + ruler.measure.snap(room * FREE_ROOM_BEFORE[align]),
        pictures: parts
          .filter(({ isPicture }) => isPicture)
          .map(({ start, end, inset }) => ({ start, end, inset })),
        parts,
        marker: row === 0 && marker !== null ? { ...marker, x: aside + marker.x } : null,
      };
    });
  });
  const lineHeight = lineHeightOf(ruler.fontSize);
  return {
    fontSize: ruler.fontSize,
    lineHeight,
    offsetTop: offsetTopIn(box, lines.length * lineHeight),
    lines,
    width: widest,
    overflows,
  };
}

/** Where the lines begin in a box, which may be too low for them. */
function offsetTopIn({ height, verticalAlign = 'middle' }: TextBox, needed: number): number {
  const freeRoom = height === null ? 0 : height - needed;
  return Math.max(0, Math.floor(freeRoom * FREE_ROOM_ABOVE[verticalAlign]));
}

function placeParts(paragraph: Paragraph, line: LineRange, ruler: Ruler): PlacedPart[] {
  const { measure, fontSize } = ruler;
  return partsOf(paragraph, { start: line.start, end: line.next }).map((part) => {
    if (!part.isPicture) {
      const visible = { ...part, end: Math.min(part.end, line.end), hyphen: false };
      return { ...part, inset: 0, width: widthOf(paragraph, visible, ruler) };
    }
    const { start, end } = part;
    // Bold or slanted pictures are a makeshift of the canvas, which the document does not show.
    const picture = measure.advance(paragraph.text.slice(start, end), fontSize, 'regular');
    const width = pictureWidth(fontSize);
    return { ...part, inset: measure.snap((width - picture) / 2), width };
  });
}
