import { kanbanColumn, type Id, type Point, type Rect } from '@zukumi/model';
import type { Size } from '../../selection/bar-place';
import { hasRoom } from '../line-buttons';

export interface CardColumn {
  readonly id: Id;
  /** From the left edge of the kanban board, in board units. */
  readonly middle: number;
  /** Where the next card begins, from the upper edge of the kanban board. */
  readonly next: number;
}

export interface CardButton extends Point {
  readonly column: Id;
}

/** At the beginning of the next card, also in an empty column. */
export function placeCardButtons(
  columns: readonly CardColumn[],
  bounds: Rect,
  zoom: number,
  size: number,
  canvas: Size,
  obstacles: readonly Rect[],
): CardButton[] {
  if (kanbanColumn.width * zoom < 2 * size) return [];
  return columns
    .map(({ id, middle, next }) => ({
      column: id,
      x: bounds.x + middle * zoom - size / 2,
      y: bounds.y + next * zoom - size / 2,
    }))
    .filter((place) => hasRoom(place, size, canvas, obstacles));
}
