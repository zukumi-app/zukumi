import type { Rect } from '@zukumi/model';
import { sizeOfRun } from '../text/index.ts';
import type { Drawing } from './drawing.ts';

export const POINTS_PER_UNIT = 0.75;
/** A printed page of A4, in points. */
const PAGE = { long: 842, short: 595 };
const SMALLEST_READABLE_POINTS = 6;

/** Whether text of this height is too small to be read on paper. */
export function isHardToRead(points: number): boolean {
  return points < SMALLEST_READABLE_POINTS;
}

/** Height of the smallest text once the drawing fits on a printed page, null without text. */
export function smallestTextInPoints(drawing: Drawing): number | null {
  const sizes = textSizesIn(drawing);
  return sizes.length === 0 ? null : Math.min(...sizes) * pointsOnPage(drawing.view);
}

/** In units of the board. */
export function textSizesIn({ groups }: Pick<Drawing, 'groups'>): number[] {
  return groups.flatMap(({ items }) =>
    items.flatMap((item) => {
      if (item.type !== 'text' || item.text.layout.lines.length === 0) return [];
      const { fontSize, lines } = item.text.layout;
      const own = lines.flatMap(({ parts }) => parts.map(({ look }) => sizeOfRun(look, fontSize)));
      return (own.length === 0 ? fontSize : Math.min(...own)) * item.scale;
    }),
  );
}

/** Small drawings stay as large as they are. */
function pointsOnPage({ width, height }: Rect): number {
  const [long, short] = [Math.max(width, height), Math.min(width, height)];
  return Math.min(POINTS_PER_UNIT, PAGE.long / long, PAGE.short / short);
}
