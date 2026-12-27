import type { ObjectOf, Rect } from '@zukumi/model';
import { fixedSize, lineHeightOf } from '../text/index.ts';
import type { DrawItem, LaidOutText } from './draw-item.ts';
import { figureWidth } from './figure-size.ts';
import type { DrawContext, SizeOf, TextPlace } from './kind-view.ts';
import { oneLine } from './one-line.ts';
import { figureItems } from './person-figure.ts';
import { textAreaOf } from './shape-text.ts';

type Shape = ObjectOf<'shape'>;

const FONT_SIZE = 12;
const LINE_HEIGHT = lineHeightOf(FONT_SIZE);
/** As high as the foot of a note. */
const ROW = 24;
/** A first name. Longer ones go on behind three dots, which take as much room as a letter is high. */
const NAME_WIDTH = 76;
const WHOLE_WIDTH = NAME_WIDTH + FONT_SIZE;
const FIGURE_HEIGHT = 14;
const FIGURE_WIDTH = figureWidth(FIGURE_HEIGHT);
/** The figure and the gap behind it. */
const FIGURE_ROOM = FIGURE_WIDTH + 3;
const PADDING = 8;
/** Beside the middle of the lower side, where connectors arrive. */
const FROM_MIDDLE = 12;
const freeBelow = { top: 1, middle: 0.5, bottom: 0 } as const;
/** Their lower right corner is a corner of the outline. */
const upright: ReadonlySet<Shape['props']['variant']> = new Set([
  'rectangle',
  'rounded_rectangle',
  'process',
]);

/** Whether the row fits between the text and the lower edge. */
function fitsInside({ props }: Shape, height: number, sizeOf: SizeOf): boolean {
  const area = textAreaOf(props.variant, props.width, height);
  const hasRoom = area.width >= FIGURE_ROOM + WHOLE_WIDTH + 2 * PADDING && height >= 2 * ROW;
  if (!upright.has(props.variant) || !hasRoom) return false;
  const text = sizeOf('text').height;
  const free = PADDING + (height - 2 * PADDING - text) * freeBelow[props.verticalAlign];
  return text === 0 || free >= ROW + props.strokeWidth / 2;
}

/**
 * Where the figure and the name of the person in charge stand: at the lower right within the shape,
 * or right below it if they would be in the way of the text or of the outline.
 */
export function assigneeRow(shape: Shape, height: number, sizeOf: SizeOf): Rect {
  const { variant, width, strokeWidth } = shape.props;
  const name = sizeOf('assignee');
  const words = FIGURE_ROOM + (name.height > LINE_HEIGHT ? WHOLE_WIDTH : name.width);
  const line = strokeWidth / 2;
  const row = { width: words, height: ROW };
  if (fitsInside(shape, height, sizeOf)) {
    const { x, width: inner } = textAreaOf(variant, width, height);
    return { ...row, x: x + inner - PADDING - line - words, y: height - ROW - line };
  }
  const beside = width / 2 + FROM_MIDDLE;
  const x = upright.has(variant) ? Math.max(width - words, beside) : beside;
  return { ...row, x, y: height + line };
}

export function assigneeBox(shape: Shape, height: number, sizeOf: SizeOf): TextPlace {
  const row = assigneeRow(shape, height, sizeOf);
  const isOnPaper = shape.props.fill !== 'none' && row.y < height;
  return {
    x: row.x + FIGURE_ROOM,
    y: row.y + (ROW - LINE_HEIGHT) / 2,
    scale: 1,
    width: NAME_WIDTH,
    height: null,
    align: 'start',
    attempts: fixedSize(FONT_SIZE),
    color: isOnPaper ? 'note-ink' : 'ink',
    growsTo: null,
  };
}

export function assigneeItems(shape: Shape, name: LaidOutText, context: DrawContext): DrawItem[] {
  const { height, sizeOf } = context;
  const row = assigneeRow(shape, height, sizeOf);
  const { y, color } = assigneeBox(shape, height, sizeOf);
  const { parts, width } = oneLine(name, FONT_SIZE);
  const start = row.x + row.width - width;
  return [
    ...figureItems(shape.props.assignee ?? '', context.figure ?? null, {
      center: start - FIGURE_ROOM + FIGURE_WIDTH / 2,
      y: row.y + (ROW - FIGURE_HEIGHT) / 2,
      height: FIGURE_HEIGHT,
      opacity: 1,
    }),
    ...parts.map((part): DrawItem => {
      const place = { x: start + part.start, y, scale: 1 };
      return { type: 'text', text: part.text, color, ...place, isExtra: true };
    }),
  ];
}
