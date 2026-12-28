import type { Rect } from '@zukumi/model';
import { inReadingOrder } from '../scene/reading-order.ts';
import { boundsOf, type Move, type Unit } from './units.ts';
import { movesTo } from './unit-moves.ts';
import { range } from '../range.ts';

export interface GridOptions {
  readonly columns: number;
  readonly gap: number;
}

/** How large a grid is with this number of columns. */
export interface GridShape {
  readonly columns: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Every column is as wide as its widest unit and every row as high as its highest, filled in reading
 * order. The top left corner of the selection stays, unless the grid would then leave the frame
 * although there is room for it.
 */
export function arrangeInGrid(
  units: readonly Unit[],
  { columns, gap }: GridOptions,
  frame: Rect | null = null,
): Move[] {
  if (units.length === 0) return [];
  const ordered = inReadingOrder(units);
  const { widths, heights } = tracksOf(ordered, columns);
  const [lefts, tops] = [startsOf(widths, gap), startsOf(heights, gap)];
  const corner = boundsOf(units);
  const x =
    frame === null ? corner.x : keptIn(corner.x, lengthOf(widths, gap), frame.x, frame.width);
  const y =
    frame === null ? corner.y : keptIn(corner.y, lengthOf(heights, gap), frame.y, frame.height);
  return movesTo(
    ordered.map((unit, index) => [
      unit,
      {
        x: x + (lefts[index % columns] ?? 0),
        y: y + (tops[Math.floor(index / columns)] ?? 0),
      },
    ]),
  );
}

/** From a single column to a single row. */
export function gridShapes(units: readonly Unit[], gap: number): GridShape[] {
  const ordered = inReadingOrder(units);
  return range(ordered.length).map((index) => {
    const columns = index + 1;
    const { widths, heights } = tracksOf(ordered, columns);
    return { columns, width: lengthOf(widths, gap), height: lengthOf(heights, gap) };
  });
}

/** Those with room in the frame. If there is none, the one that needs the least room beyond it. */
export function shapesWithin(shapes: readonly GridShape[], frame: Rect): readonly GridShape[] {
  const beyond = ({ width, height }: GridShape): number =>
    Math.max(0, width - frame.width) + Math.max(0, height - frame.height);
  const fitting = shapes.filter((shape) => beyond(shape) === 0);
  return fitting.length > 0 ? fitting : [closest(shapes, beyond)];
}

/** The one with proportions most like those of the rectangle. */
export function shapeLike(shapes: readonly GridShape[], { width, height }: Rect): GridShape {
  return closest(shapes, (shape) =>
    Math.abs(Math.log((shape.width * height) / (shape.height * width))),
  );
}

export function shapeOfWidth(shapes: readonly GridShape[], width: number): GridShape {
  return closest(shapes, (shape) => Math.abs(shape.width - width));
}

function closest(shapes: readonly GridShape[], distance: (shape: GridShape) => number): GridShape {
  return shapes.reduce((best, shape) => (distance(shape) < distance(best) ? shape : best));
}

interface Tracks {
  readonly widths: readonly number[];
  readonly heights: readonly number[];
}

function tracksOf(ordered: readonly Unit[], columns: number): Tracks {
  const [widths, heights]: [number[], number[]] = [[], []];
  for (const [index, { rect }] of ordered.entries()) {
    const [column, row] = [index % columns, Math.floor(index / columns)];
    widths[column] = Math.max(widths[column] ?? 0, rect.width);
    heights[row] = Math.max(heights[row] ?? 0, rect.height);
  }
  return { widths, heights };
}

function startsOf(lengths: readonly number[], gap: number): number[] {
  let next = 0;
  return lengths.map((length) => {
    const start = next;
    next += length + gap;
    return start;
  });
}

function lengthOf(lengths: readonly number[], gap: number): number {
  return lengths.reduce((sum, length) => sum + length, gap * (lengths.length - 1));
}

/** Whole units, so that rounding cannot push anything out at the far end. */
function keptIn(start: number, length: number, from: number, room: number): number {
  return Math.max(from, Math.min(start, Math.floor(from + room - length)));
}
