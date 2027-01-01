import type { Point, Rect } from '@zukumi/model';
import { zoomLimits } from '@zukumi/model/service';
import { centerOf, clamp, type Size } from '../geometry.ts';

/** Which part of the board is shown: the point in the middle, and CSS pixels per board unit. */
export interface View {
  readonly center: Point;
  readonly zoom: number;
}

export function toScreen(view: View, size: Size, point: Point): Point {
  return {
    x: (point.x - view.center.x) * view.zoom + size.width / 2,
    y: (point.y - view.center.y) * view.zoom + size.height / 2,
  };
}

export function toBoard(view: View, size: Size, point: Point): Point {
  return {
    x: (point.x - size.width / 2) / view.zoom + view.center.x,
    y: (point.y - size.height / 2) / view.zoom + view.center.y,
  };
}

export function rectToScreen(view: View, size: Size, rect: Rect): Rect {
  return {
    ...toScreen(view, size, rect),
    width: rect.width * view.zoom,
    height: rect.height * view.zoom,
  };
}

export function visibleRect(view: View, size: Size): Rect {
  return {
    ...toBoard(view, size, { x: 0, y: 0 }),
    width: size.width / view.zoom,
    height: size.height / view.zoom,
  };
}

/** Moves the board with the pointer by CSS pixels. */
export function panned(view: View, by: Point): View {
  return {
    ...view,
    center: { x: view.center.x - by.x / view.zoom, y: view.center.y - by.y / view.zoom },
  };
}

/** Zooms so that the board stays in place under the anchor. */
export function zoomed(view: View, size: Size, factor: number, anchor: Point): View {
  const zoom = clamp(view.zoom * factor, zoomLimits.min, zoomLimits.max);
  const fixed = toBoard(view, size, anchor);
  return {
    zoom,
    center: {
      x: fixed.x - (anchor.x - size.width / 2) / zoom,
      y: fixed.y - (anchor.y - size.height / 2) / zoom,
    },
  };
}

export interface Insets {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** How far covered areas reach in from each side. An area counts for the side it is closest to. */
export function coveredInsets(size: Size, obstacles: readonly Rect[]): Insets {
  const insets = { left: 0, top: 0, right: 0, bottom: 0 };
  for (const rect of obstacles) {
    const reach = {
      left: rect.x + rect.width,
      top: rect.y + rect.height,
      right: size.width - rect.x,
      bottom: size.height - rect.y,
    };
    const sides = ['left', 'top', 'right', 'bottom'] as const;
    // The side that loses the smallest share of the canvas.
    const share = (side: (typeof sides)[number]): number =>
      reach[side] / (side === 'left' || side === 'right' ? size.width : size.height);
    const closest = sides.reduce((best, side) => (share(side) < share(best) ? side : best));
    insets[closest] = Math.max(insets[closest], reach[closest]);
  }
  return insets;
}

export interface Fit {
  readonly margin: number;
  readonly maxZoom: number;
  /** Smaller only where the whole matters more than what can still be read. */
  readonly minZoom?: number;
}

const LARGEST_MARGIN_SHARE = 1 / 8;
/** Of the canvas. What is shown gets at least this much, even if bars then cover some of it. */
export const LEAST_SHARE = 1 / 3;

/** Shows the whole rectangle in the part of the canvas nothing covers. */
export function fitted(rect: Rect, size: Size, covered: Insets, fit: Fit): View {
  const { margin, maxZoom, minZoom = zoomLimits.min } = fit;
  const marginX = Math.min(margin, size.width * LARGEST_MARGIN_SHARE);
  const marginY = Math.min(margin, size.height * LARGEST_MARGIN_SHARE);
  const left = Math.max(marginX, covered.left);
  const top = Math.max(marginY, covered.top);
  const free = {
    width: size.width - left - Math.max(marginX, covered.right),
    height: size.height - top - Math.max(marginY, covered.bottom),
  };
  const width = Math.max(size.width * LEAST_SHARE, free.width);
  const height = Math.max(size.height * LEAST_SHARE, free.height);
  const zoom = clamp(
    Math.min(width / Math.max(rect.width, 1), height / Math.max(rect.height, 1), maxZoom),
    minZoom,
    zoomLimits.max,
  );
  const middle = centerOf(rect);
  return {
    zoom,
    center: {
      x: middle.x - (left + free.width / 2 - size.width / 2) / zoom,
      y: middle.y - (top + free.height / 2 - size.height / 2) / zoom,
    },
  };
}

/** To the edges and to what covers the canvas, so that an object can also be connected and dragged. */
export const VISIBLE_MARGIN = 48;

/** The smallest move after which the rectangle lies in the part nothing covers. */
export function revealed(view: View, size: Size, covered: Insets, rect: Rect): View {
  const seen = rectToScreen(view, size, rect);
  const by = {
    x: shiftInto(
      seen.x,
      seen.width,
      covered.left + VISIBLE_MARGIN,
      size.width - covered.right - VISIBLE_MARGIN,
    ),
    y: shiftInto(
      seen.y,
      seen.height,
      covered.top + VISIBLE_MARGIN,
      size.height - covered.bottom - VISIBLE_MARGIN,
    ),
  };
  return by.x === 0 && by.y === 0 ? view : panned(view, by);
}

/** Whether the rectangle has a place in the part nothing covers without zooming out. */
export function hasRoom(view: View, size: Size, covered: Insets, rect: Rect): boolean {
  const room = {
    width: size.width - covered.left - covered.right - 2 * VISIBLE_MARGIN,
    height: size.height - covered.top - covered.bottom - 2 * VISIBLE_MARGIN,
  };
  return rect.width * view.zoom <= room.width && rect.height * view.zoom <= room.height;
}

function shiftInto(start: number, length: number, from: number, to: number): number {
  if (length > to - from) {
    // Too large to fit: leave it if it already fills the room, otherwise show its middle.
    return start <= from && start + length >= to ? 0 : (from + to) / 2 - (start + length / 2);
  }
  if (start < from) return from - start;
  return Math.min(0, to - (start + length));
}
