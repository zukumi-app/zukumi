import type { TableGrid } from '@zukumi/engine';
import type { Id, Point, Rect } from '@zukumi/model';
import { overlaps, type Size } from '../selection/bar-place';
import type { TableLine } from './table/table-operations';

export interface LineButton extends Point {
  line: TableLine;
  after: Id;
  append: boolean;
}

/** Connection points lie this far outside the middle of each side in screen pixels. */
export const connectionDistance = 20;
/** Between the object and a button beside the connection point. */
export const close = 8;

/** The size of a button, and where it may lie. */
export interface ButtonRoom {
  readonly size: number;
  readonly canvas: Size;
  readonly obstacles: readonly Rect[];
  /** Whether no other object lies within a distance from a point on the canvas. */
  readonly isFree: (at: Point, reach: number) => boolean;
}

export function placeLineButtons(
  bounds: Rect,
  grid: TableGrid,
  room: ButtonRoom,
  pointer: Point | null,
): LineButton[] {
  const { size } = room;
  if (Math.min(bounds.width, bounds.height) < 2 * size) return [];
  const between = pointer === null ? null : atDivider(bounds, grid, size, pointer);
  return [
    ...atEnd('rows', grid, bounds, room),
    ...atEnd('columns', grid, bounds, room),
    ...(between === null ? [] : [between]),
  ].filter((place) => hasRoom(place, room));
}

/** Behind the last row or column, if there is any. */
function atEnd(line: TableLine, grid: TableGrid, bounds: Rect, room: ButtonRoom): LineButton[] {
  const after = grid[line].at(-1)?.id;
  if (after === undefined) return [];
  const isOnTheLeft = line === 'columns' && grid.direction === 'rtl';
  const { size } = room;
  const isBelow = line === 'rows';
  const { x, y, width, height } = bounds;
  const [edge, start, length] = isBelow ? [y + height, x, width] : [x + width, y, height];
  const middle = start + length / 2 - size / 2;
  const at = (along: number, away: number): Point =>
    isBelow ? { x: along, y: away } : { x: away, y: along };
  // A button lies at its upper left corner, so on the left its own width comes on top.
  const beyondBy = (gap: number): number => (isOnTheLeft ? x - gap - size : edge + gap);
  const beyond = at(middle, beyondBy(beyondConnection(size)));
  const beside = stepsAside(length, size).map((step) => at(middle + step, beyondBy(close)));
  const place = [beyond, ...beside].find((each) => hasRoom(each, room));
  return place === undefined ? [] : [{ line, after, append: true, ...place }];
}

/** From the middle of a side past its connection point, the closest first, clear of both corners. */
function stepsAside(length: number, size: number): number[] {
  const first = size + connectionDistance;
  const count = Math.max(1, Math.floor((length / 2 - 1.5 * size - first) / size) + 1);
  return Array.from({ length: count }, (_, index) => first + index * size).flatMap((step) => [
    step,
    -step,
  ]);
}

/** How far from the object a button lies that leaves room for the connection point. */
export function beyondConnection(size: number): number {
  return Math.max(36, connectionDistance + size / 2);
}

/** Whether a button there is all on the canvas and nothing covers it. */
export function hasRoom({ x, y }: Point, room: ButtonRoom): boolean {
  const { size, canvas, obstacles, isFree } = room;
  if (x < 0 || y < 0 || x + size > canvas.width || y + size > canvas.height) return false;
  if (obstacles.some((area) => overlaps({ x, y, width: size, height: size }, area))) return false;
  return isFree({ x: x + size / 2, y: y + size / 2 }, size / 2);
}

function atDivider(bounds: Rect, grid: TableGrid, size: number, pointer: Point): LineButton | null {
  const found = [
    ...dividersNear('rows', bounds, grid, { size, pointer }),
    ...dividersNear('columns', bounds, grid, { size, pointer }),
  ];
  const [first, ...others] = found;
  if (first === undefined) return null;
  return others.reduce((best, each) => (each.away < best.away ? each : best), first).button;
}

interface Divider {
  /** From the pointer. */
  readonly away: number;
  readonly button: LineButton;
}

/** Between two rows or columns, at the edge where the pointer is. */
function dividersNear(
  line: TableLine,
  bounds: Rect,
  grid: TableGrid,
  { size, pointer }: { readonly size: number; readonly pointer: Point },
): Divider[] {
  const half = size / 2;
  const isRow = line === 'rows';
  const [right, down] = [pointer.x - bounds.x, pointer.y - bounds.y];
  const [across, along] = isRow ? [right, down] : [down, right];
  if (Math.abs(across) > half) return [];
  const [side, whole] = isRow ? [bounds.height, grid.height] : [bounds.width, grid.width];
  const isReversed = !isRow && grid.direction === 'rtl';
  return grid[line].slice(0, -1).flatMap((track) => {
    const end = ((isReversed ? track.start : track.start + track.size) * side) / whole;
    if (Math.abs(along - end) > half) return [];
    // At the middle, move along the divider just enough to leave the connector target free.
    const inset = Math.abs(end - side / 2) < size ? size - connectionDistance : 0;
    const [x, y] = isRow ? [inset, end] : [end, inset];
    const place = { x: bounds.x + x - half, y: bounds.y + y - half };
    const button = { line, after: track.id, append: false, ...place };
    return [{ away: Math.hypot(across, along - end), button }];
  });
}
