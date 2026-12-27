import { plainText, type Rect, type TextField } from '@zukumi/model';
import type { Size } from '../geometry.ts';
import { fixedSize, lineHeightOf } from '../text/index.ts';
import type { DrawItem, LaidOutText } from './draw-item.ts';
import type { TextPlace } from './kind-view.ts';
import { firstLines } from './one-line.ts';

const FONT_SIZE = 16;
const HEIGHT = lineHeightOf(FONT_SIZE);
const GAP = 8;
/** Room for the sign that a title goes on. */
const MORE_WIDTH = FONT_SIZE;
/** Average width of a letter in relation to its height. */
const LETTER_WIDTH = 0.55;

/** A title above an object, so that it covers nothing of the content. */
export function titlePlace(width: number, titleScale = 1): TextPlace {
  return {
    x: 0,
    y: -HEIGHT - GAP,
    scale: titleScale,
    width: Math.max(1, width / titleScale - MORE_WIDTH),
    height: HEIGHT,
    align: 'start',
    attempts: fixedSize(FONT_SIZE),
    color: 'ink-soft',
    growsTo: null,
  };
}

/** The first line, and three dots if there is more. */
export function titleItems(
  title: LaidOutText | null,
  { x, y, scale, color }: TextPlace,
): DrawItem[] {
  if (title === null || (title.layout.lines[0]?.width ?? 0) === 0) return [];
  return firstLines(title, 1, MORE_WIDTH).map(({ text, start }) => ({
    type: 'text',
    text,
    color,
    x: (x + start) * scale,
    y: y * scale,
    scale,
  }));
}

/** About where the title stands. Its exact width only matters for drawing. */
export function titleArea(title: TextField | undefined, width: number, titleScale = 1): Rect {
  const letters = title === undefined ? 0 : plainText(title.content).length;
  return {
    x: 0,
    y: (-HEIGHT - GAP) * titleScale,
    width: Math.min(width, letters * FONT_SIZE * LETTER_WIDTH * titleScale),
    height: (HEIGHT + GAP) * titleScale,
  };
}

/** Around the object and its title. */
export function withTitleAbove({ width, height }: Size, titleScale = 1): Rect {
  const above = (HEIGHT + GAP) * titleScale;
  return { x: 0, y: -above, width, height: height + above };
}
