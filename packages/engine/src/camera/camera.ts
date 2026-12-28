import type { Point, Rect } from '@zukumi/model';
import { zoomLimits } from '@zukumi/model/service';
import type { Size } from '../geometry.ts';
import {
  coveredInsets,
  type Fit,
  fitted,
  hasRoom,
  type Insets,
  panned,
  revealed,
  toBoard,
  toScreen,
  type View,
  VISIBLE_MARGIN,
  visibleRect,
  zoomed,
} from './view.ts';

const SLIDE_GAP = 16;

/** The current view. It changes at once, and never by itself. */
export class Camera {
  view: View = { center: { x: 0, y: 0 }, zoom: 1 };
  size: Size = { width: 1, height: 1 };
  /** While a person moves the view by hand, nothing else does. */
  isHeld = false;
  #covered: Insets = { left: 0, top: 0, right: 0, bottom: 0 };

  get covered(): Insets {
    return this.#covered;
  }

  get visible(): Rect {
    return visibleRect(this.view, this.size);
  }

  setObstacles(rects: readonly Rect[]): void {
    this.#covered = coveredInsets(this.size, rects);
  }

  toBoard(point: Point): Point {
    return toBoard(this.view, this.size, point);
  }

  toScreen(point: Point): Point {
    return toScreen(this.view, this.size, point);
  }

  pan(by: Point): void {
    this.view = panned(this.view, by);
  }

  zoom(factor: number, anchor: Point): void {
    this.view = zoomed(this.view, this.size, factor, anchor);
  }

  fit(rect: Rect, fit: Fit): void {
    if (!this.isHeld) this.view = fitted(rect, this.size, this.#covered, fit);
  }

  /** As large as it fits, with a small gap to the edges and to what covers the canvas. */
  fill(rect: Rect): void {
    if (this.isHeld) return;
    this.view = this.#fitting(rect, SLIDE_GAP, zoomLimits.max);
  }

  /** Whether it can be seen as a whole without zooming out. */
  hasRoomFor(rect: Rect, above = VISIBLE_MARGIN): boolean {
    return hasRoom(this.view, this.size, this.#coveredWith(above), rect);
  }

  /** As if more were covered at the top, so that something of the page has room above an object. */
  #coveredWith(above: number): Insets {
    return { ...this.#covered, top: this.#covered.top + above - VISIBLE_MARGIN };
  }

  /**
   * Moves only as far as needed, and zooms out only if there is not enough room. What was in the
   * middle stays as close to it as possible, so that nobody has to look for it.
   */
  include(rect: Rect, maxZoom: number, above = VISIBLE_MARGIN): void {
    if (this.isHeld) return;
    if (!this.hasRoomFor(rect, above)) {
      const { zoom } = this.#fitting(rect, VISIBLE_MARGIN, maxZoom, this.#coveredWith(above));
      this.view = { ...this.view, zoom };
    }
    this.reveal(rect, above);
  }

  /** Keeps the gap also to what covers the canvas. */
  #fitting(rect: Rect, gap: number, maxZoom: number, covered = this.#covered): View {
    const { left, top, right, bottom } = covered;
    const kept = { left: left + gap, top: top + gap, right: right + gap, bottom: bottom + gap };
    return fitted(rect, this.size, kept, { margin: 0, maxZoom });
  }

  reveal(rect: Rect, above = VISIBLE_MARGIN): void {
    if (!this.isHeld) this.view = revealed(this.view, this.size, this.#coveredWith(above), rect);
  }
}
