import type { ObjectOf, Rect } from '@zukumi/model';
import { union } from '../geometry.ts';
import {
  circleRow,
  rowWidth,
  slotsOf,
  smallCircle,
  squareOf,
  type CirclePlace,
} from './circle-size.ts';
import type { SizeOf } from './kind-view.ts';
import { textAreaOf } from './shape-text.ts';

type Shape = ObjectOf<'shape'>;

const { size: SIZE } = smallCircle;
/** With a little room below the circles. */
const ROW = SIZE + 2;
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

/** Whether the circles fit between the text and the lower edge. */
function fitsInside({ props }: Shape, row: number, height: number, sizeOf: SizeOf): boolean {
  const area = textAreaOf(props.variant, props.width, height);
  const hasRoom = area.width >= 2 * (FROM_MIDDLE + row + PADDING) && height >= 2 * ROW;
  if (!upright.has(props.variant) || !hasRoom) return false;
  const text = sizeOf('text').height;
  const free = PADDING + (height - 2 * PADDING - text) * freeBelow[props.verticalAlign];
  return text === 0 || free >= ROW + props.strokeWidth / 2;
}

/**
 * Where the circles of those in charge stand: at the lower right within the shape, or right
 * below it if they would be in the way of the text or of the outline.
 */
export function circlesOnShape(shape: Shape, height: number, sizeOf: SizeOf): CirclePlace[] {
  const { variant, width, strokeWidth } = shape.props;
  const line = strokeWidth / 2;
  const { length: count } = slotsOf(shape);
  const row = rowWidth(count, SIZE);
  const rowAt = (x: number, y: number) => circleRow({ ...smallCircle, x, y }, count);
  if (fitsInside(shape, row, height, sizeOf)) {
    const { x, width: inner } = textAreaOf(variant, width, height);
    return rowAt(x + inner - PADDING - line - row, height - ROW - line);
  }
  const beside = width / 2 + FROM_MIDDLE;
  const x = upright.has(variant) ? Math.max(width - row, beside) : beside;
  return rowAt(x, height + line + ROW - SIZE);
}

/** Around all of them, null without any. */
export function areaOfCircles(shape: Shape, height: number, sizeOf: SizeOf): Rect | null {
  const places = circlesOnShape(shape, height, sizeOf);
  return union(places.map((place) => squareOf(place)));
}
