import { BOARD_FONT, type TextMeasure } from './measure.ts';
import type { StyledParagraph } from './styled.ts';

/** What stands before an item of a list. It is no part of the text. */
export interface ListMarker {
  readonly type: 'bullet' | 'number' | 'check';
  /** Empty for a box to tick, which is drawn. */
  readonly text: string;
  /** From the side where the paragraph starts reading. */
  readonly x: number;
  readonly width: number;
  readonly checked: boolean;
}

export interface ListPlace {
  /** Distance of the text from the side where the paragraph starts reading. */
  readonly indent: number;
  /** Null for a paragraph outside of lists, and for one that goes on with an item. */
  readonly marker: ListMarker | null;
}

const LIST_INDENT = Number.parseFloat(BOARD_FONT.listIndent);
/** In em: between marker and text, and the side of a box to tick. */
const MARKER_GAP = 0.35;
export const CHECK_SIZE = 0.9;
const BULLET = '•';

/** Places markers and texts of all paragraphs, so that equal levels stand below each other. */
export function placeLists(
  paragraphs: readonly StyledParagraph[],
  fontSize: number,
  measure: TextMeasure,
): ListPlace[] {
  const markers = paragraphs.map((paragraph) => markerOf(paragraph, fontSize, measure));
  const widest = Math.max(0, ...markers.map((marker) => marker?.width ?? 0));
  // Long numbers need more room than one step, and then every level gets it.
  const step = Math.max(LIST_INDENT, widest / fontSize + MARKER_GAP) * fontSize;
  return paragraphs.map(({ list }, index) => {
    const marker = markers[index] ?? null;
    if (list === null) return { indent: 0, marker: null };
    const indent = measure.snap((list.level + 1) * step);
    if (marker === null) return { indent, marker };
    const x = measure.snap(indent - MARKER_GAP * fontSize - marker.width);
    return { indent, marker: { ...marker, x } };
  });
}

function markerOf(
  { list, number, goesOn }: StyledParagraph,
  fontSize: number,
  measure: TextMeasure,
): Omit<ListMarker, 'x'> | null {
  if (list === null || goesOn === true) return null;
  const { list: type, checked = false } = list;
  if (type === 'check') return { type, text: '', width: CHECK_SIZE * fontSize, checked };
  const text = type === 'bullet' ? BULLET : `${String(number ?? 1)}.`;
  return { type, text, width: measure.width(text, fontSize, 'regular'), checked };
}
