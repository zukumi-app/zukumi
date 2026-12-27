import type { Point, Rect } from '@zukumi/model';
import { overlaps, type Size } from '../selection/bar-place';

/** As far as the frame around several objects lies outside of them. */
const frameDistance = 8;
const edge = 12;

/**
 * Beside the upper right corner of the selection, far enough away from the handle there. It stays
 * inside the canvas and next to whatever would cover it.
 */
export function placeGrip(
  selection: Rect,
  size: number,
  canvas: Size,
  obstacles: readonly Rect[],
): Point {
  const beside = selection.x + selection.width + frameDistance + size / 2;
  const at = {
    x: clamp(beside, canvas.width - size - edge),
    y: clamp(selection.y - frameDistance, canvas.height - size - edge),
  };
  const isFree = (place: Point): boolean =>
    place.x >= edge &&
    place.y >= edge &&
    place.y + size <= canvas.height - edge &&
    !obstacles.some((obstacle) => overlaps({ ...place, width: size, height: size }, obstacle));
  if (isFree(at)) return at;
  const around = obstacles.flatMap(({ x, y, height }) => [
    { x: x - size - edge, y: at.y },
    { x: at.x, y: y + height + edge },
    { x: at.x, y: y - size - edge },
  ]);
  const distance = ({ x, y }: Point): number => Math.hypot(x - at.x, y - at.y);
  return around.filter(isFree).sort((a, b) => distance(a) - distance(b))[0] ?? at;
}

function clamp(value: number, highest: number): number {
  return Math.max(edge, Math.min(value, highest));
}
