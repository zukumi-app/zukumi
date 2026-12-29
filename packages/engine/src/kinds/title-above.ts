import { plainText, type Density, type Rect, type TextField } from '@zukumi/model';
import type { Size } from '../geometry.ts';
import { fixedSize, lineHeightOf } from '../text/index.ts';
import type { DrawItem, LaidOutText } from './draw-item.ts';
import type { TextPlace } from './kind-view.ts';
import { firstLines } from './one-line.ts';

const FONT_SIZE = { compact: 16, regular: 26 } as const;
const GAP = 8;
/** Average width of a letter in relation to its height. */
const LETTER_WIDTH = 0.55;

export interface Titled extends Size {
  readonly density: Density;
}

/** From afar every title has the same size, however large its letters are otherwise. */
function measuresOf(
  density: Density,
  titleScale: number,
): { readonly fontSize: number; readonly height: number; readonly scale: number } {
  const fontSize = FONT_SIZE[density];
  const scale = Math.max(1, (titleScale * FONT_SIZE.compact) / fontSize);
  return { fontSize, height: lineHeightOf(fontSize), scale };
}

/** A title above an object, so that it covers nothing of the content. */
export function titlePlace({ width, density }: Titled, titleScale = 1): TextPlace {
  const { fontSize, height, scale } = measuresOf(density, titleScale);
  return {
    x: 0,
    y: -height - GAP,
    scale,
    // Beside it there is room for the sign that a title goes on.
    width: Math.max(1, width / scale - fontSize),
    height,
    align: 'start',
    attempts: fixedSize(fontSize),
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
  return firstLines(title, 1, title.layout.fontSize).map(({ text, start }) => ({
    type: 'text',
    text,
    color,
    x: (x + start) * scale,
    y: y * scale,
    scale,
  }));
}

/** About where the title stands. Its exact width only matters for drawing. */
export function titleArea(
  title: TextField | undefined,
  { width, density }: Titled,
  titleScale = 1,
): Rect {
  const { fontSize, height, scale } = measuresOf(density, titleScale);
  const letters = title === undefined ? 0 : plainText(title.content).length;
  return {
    x: 0,
    y: (-height - GAP) * scale,
    width: Math.min(width, letters * fontSize * LETTER_WIDTH * scale),
    height: (height + GAP) * scale,
  };
}

/** Around the object and its title. */
export function withTitleAbove({ width, height, density }: Titled, titleScale = 1): Rect {
  const title = measuresOf(density, titleScale);
  const above = (title.height + GAP) * title.scale;
  return { x: 0, y: -above, width, height: height + above };
}
