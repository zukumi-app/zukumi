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

export function placeLineButtons(
  bounds: Rect,
  grid: TableGrid,
  size: number,
  canvas: Size,
  obstacles: readonly Rect[],
  pointer: Point | null,
): LineButton[] {
  const { x, y, width, height } = bounds;
  const row = grid.rows.at(-1);
  const column = grid.columns.at(-1);
  if (Math.min(width, height) < 2 * size) return [];

  const half = size / 2;
  const gap = beyondConnection(size);
  const isFree = (place: Point) => hasRoom(place, size, canvas, obstacles);
  const buttons: LineButton[] = [];
  if (row !== undefined) {
    const middle = x + width / 2 - half;
    const beyond = { x: middle, y: y + height + gap };
    const beside = { x: middle + size + connectionDistance, y: y + height + close };
    const place = isFree(beyond) ? beyond : beside;
    buttons.push({ line: 'rows', after: row.id, append: true, ...place });
  }
  if (column !== undefined) {
    const middle = y + height / 2 - half;
    const beyond = { x: x + width + gap, y: middle };
    const beside = { x: x + width + close, y: middle + size + connectionDistance };
    const place = isFree(beyond) ? beyond : beside;
    buttons.push({ line: 'columns', after: column.id, append: true, ...place });
  }
  if (pointer !== null) {
    const between = atDivider(bounds, grid, size, pointer);
    if (between !== null) buttons.push(between);
  }
  return buttons.filter(isFree);
}

/** How far from the object a button lies that leaves room for the connection point. */
export function beyondConnection(size: number): number {
  return Math.max(36, connectionDistance + size / 2);
}

/** Whether a button there is all on the canvas and nothing covers it. */
export function hasRoom(
  { x, y }: Point,
  size: number,
  canvas: Size,
  obstacles: readonly Rect[],
): boolean {
  if (x < 0 || y < 0 || x + size > canvas.width || y + size > canvas.height) return false;
  return !obstacles.some((area) => overlaps({ x, y, width: size, height: size }, area));
}

function atDivider(bounds: Rect, grid: TableGrid, size: number, pointer: Point): LineButton | null {
  const half = size / 2;
  let nearest: LineButton | null = null;
  let distance = Infinity;
  for (const line of ['rows', 'columns'] as const) {
    const rows = line === 'rows';
    const side = rows ? bounds.height : bounds.width;
    const scale = side / (rows ? grid.height : grid.width);
    const across = rows ? pointer.x - bounds.x : pointer.y - bounds.y;
    const along = rows ? pointer.y - bounds.y : pointer.x - bounds.x;
    if (Math.abs(across) > half) continue;
    const tracks = grid[line];
    for (const [index, track] of tracks.entries()) {
      if (index === tracks.length - 1) break;
      const end = (track.start + track.size) * scale;
      const away = Math.hypot(across, along - end);
      if (Math.abs(along - end) > half || away >= distance) continue;
      distance = away;
      // At the middle, move along the divider just enough to leave the connector target free.
      const inset = Math.abs(end - side / 2) < size ? size - connectionDistance : 0;
      nearest = {
        line,
        after: track.id,
        append: false,
        x: bounds.x + (rows ? inset : end) - half,
        y: bounds.y + (rows ? end : inset) - half,
      };
    }
  }
  return nearest;
}
