import type { Point, Rect } from '@zukumi/model';
import type { Size } from '../../selection/bar-place';
import { beyondConnection, close, connectionDistance, hasRoom } from '../line-buttons';
import type { Side } from './mindmap-operations';

/**
 * Beside a topic, where its branch goes on: beyond the connection point, or below it if a topic is
 * there already. Null without any room.
 */
export function placeTopicButton(
  { x, y, width, height }: Rect,
  side: Side,
  size: number,
  canvas: Size,
  obstacles: readonly Rect[],
): Point | null {
  const at = (gap: number): number => (side === 'right' ? x + width + gap : x - gap - size);
  const middle = y + height / 2 - size / 2;
  const places = [
    { x: at(beyondConnection(size)), y: middle },
    { x: at(close), y: middle + size / 2 + connectionDistance },
  ];
  return places.find((place) => hasRoom(place, size, canvas, obstacles)) ?? null;
}
