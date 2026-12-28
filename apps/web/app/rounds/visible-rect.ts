import type { Rect } from '@zukumi/model';
import type { BoardView } from '@zukumi/model/service';
import { isWithin } from '../selection/bar-place';

export interface CanvasSize {
  readonly width: number;
  readonly height: number;
}

/** The part of the board a canvas shows. */
export function visibleRect({ center, zoom }: BoardView, { width, height }: CanvasSize): Rect {
  const size = { width: width / zoom, height: height / zoom };
  return { x: center.x - size.width / 2, y: center.y - size.height / 2, ...size };
}

const margin = 90;

/** Shows a part of the board as large as it fits, but never larger than it is. */
export function viewOfRect(rect: Rect, { width, height }: CanvasSize): BoardView {
  const zoom = Math.min(
    1,
    Math.max(0.02, (width - 2 * margin) / rect.width),
    Math.max(0.02, (height - 2 * margin) / rect.height),
  );
  return { center: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }, zoom };
}

/** Where a part of the board lies on the canvas, in CSS pixels. */
export function rectOnCanvas(rect: Rect, view: BoardView, canvas: CanvasSize): Rect {
  const shown = visibleRect(view, canvas);
  return {
    x: (rect.x - shown.x) * view.zoom,
    y: (rect.y - shown.y) * view.zoom,
    width: rect.width * view.zoom,
    height: rect.height * view.zoom,
  };
}

/** Whether all of it is on the canvas and nothing covers any of it. */
export function isInPlainView(rect: Rect, canvas: CanvasSize, covered: readonly Rect[]): boolean {
  const { x, y, width, height } = rect;
  const isInside = x >= 0 && y >= 0 && x + width <= canvas.width && y + height <= canvas.height;
  return isInside && !covered.some((bar) => isWithin(bar, rect));
}
