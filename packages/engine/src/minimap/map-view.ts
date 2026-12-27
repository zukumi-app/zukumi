import type { Point, Rect } from '@zukumi/model';
import { centerOf, union, type Size } from '../geometry.ts';

/** How the board lies on the map. */
export interface MapView {
  /** Pixels of the map per unit of the board. */
  readonly scale: number;
  /** Where the origin of the board lies on the map. */
  readonly origin: Point;
}

const MARGIN = 6;

/** Fits all content and the visible part of the board into the map. */
export function mapViewOf(content: Rect | null, visible: Rect, size: Size): MapView {
  const shown = union(content === null ? [visible] : [content, visible]) ?? visible;
  const scale = Math.min(
    Math.max(1, size.width - 2 * MARGIN) / shown.width,
    Math.max(1, size.height - 2 * MARGIN) / shown.height,
  );
  const middle = centerOf(shown);
  return {
    scale,
    origin: { x: size.width / 2 - middle.x * scale, y: size.height / 2 - middle.y * scale },
  };
}

export function rectOnMap({ scale, origin }: MapView, rect: Rect): Rect {
  return {
    x: origin.x + rect.x * scale,
    y: origin.y + rect.y * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

export function pointOnBoard({ scale, origin }: MapView, point: Point): Point {
  return { x: (point.x - origin.x) / scale, y: (point.y - origin.y) / scale };
}
