import type { Point, Rect } from '@zukumi/model';
import { zoomLimits } from '@zukumi/model/service';
import type { Size } from '../geometry.ts';
import type { Glide, glideBetween } from './glide.ts';
import {
  coveredInsets,
  type Fit,
  fitted,
  hasRoom,
  type Insets,
  LEAST_SHARE,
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
/** Milliseconds between two pictures. The first one after a command already shows a difference. */
const FRAME = 16;

function isSame(one: View, other: View): boolean {
  const { center, zoom } = one;
  return zoom === other.zoom && center.x === other.center.x && center.y === other.center.y;
}

/** The current view. It changes at once, and by itself only while it glides to another place. */
export class Camera {
  size: Size = { width: 1, height: 1 };
  /** While a person moves the view by hand, nothing else does. */
  isHeld = false;
  #view: View = { center: { x: 0, y: 0 }, zoom: 1 };
  #glide: Glide | null = null;
  #setOffAt: number | null = null;
  #covered: Insets = { left: 0, top: 0, right: 0, bottom: 0 };

  /** What is shown right now. */
  get view(): View {
    return this.#view;
  }

  /** Whoever moves the view goes before any glide. */
  set view(view: View) {
    this.#glide = null;
    this.#view = view;
  }

  /** Where the view will come to rest. */
  get goal(): View {
    return this.#glide?.to ?? this.#view;
  }

  /** Leads from here to where the change would have jumped if the last glide had ended already. */
  glide(change: () => void, between: typeof glideBetween): void {
    const { goal } = this;
    const [from, running] = [this.#view, this.#glide];
    this.view = goal;
    change();
    const to = this.#view;
    this.#view = from;
    this.#glide = running;
    if (isSame(to, goal)) return;
    this.#glide = between(from, to, this.size);
    this.#setOffAt = null;
  }

  /** Moves on with a glide. Returns whether it still goes on. */
  advance(now: number): boolean {
    if (this.#glide === null) return false;
    this.#setOffAt ??= now - FRAME;
    const share = (now - this.#setOffAt) / this.#glide.duration;
    if (share >= 1) {
      this.arrive();
      return false;
    }
    this.#view = this.#glide.at(share);
    return true;
  }

  /** Ends a glide where it leads to. */
  arrive(): void {
    this.view = this.goal;
  }

  /** Ends a glide where it is. */
  halt(): void {
    this.view = this.#view;
  }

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

  /**
   * As large as it fits, with a small gap to the edges and to what covers the canvas. All of it is
   * shown, also where people could not zoom out that far themselves.
   */
  fill(rect: Rect): void {
    if (this.isHeld) return;
    this.view = this.#fitting(rect, SLIDE_GAP, { maxZoom: zoomLimits.max, minZoom: 0 });
  }

  /** Whether it can be seen as a whole without zooming out. */
  hasRoomFor(rect: Rect, above = VISIBLE_MARGIN): boolean {
    return hasRoom(this.view, this.size, this.#coveredWith(above), rect);
  }

  /**
   * As if more were covered at the top, so that something of the page has room above an object. On a
   * small canvas the object goes first.
   */
  #coveredWith(above: number): Insets {
    const { top, bottom } = this.#covered;
    const { height } = this.size;
    const spare = height - top - bottom - 2 * VISIBLE_MARGIN - height * LEAST_SHARE;
    return {
      ...this.#covered,
      top: top + Math.min(above - VISIBLE_MARGIN, Math.max(0, spare)),
    };
  }

  /**
   * Moves only as far as needed, and zooms out only if there is not enough room. What was in the
   * middle stays as close to it as possible, so that nobody has to look for it.
   */
  include(rect: Rect, maxZoom: number, above = VISIBLE_MARGIN): void {
    if (this.isHeld) return;
    if (!this.hasRoomFor(rect, above)) {
      const { zoom } = this.#fitting(rect, VISIBLE_MARGIN, { maxZoom }, this.#coveredWith(above));
      this.view = { ...this.view, zoom: Math.min(zoom, this.view.zoom) };
    }
    this.reveal(rect, above);
  }

  /** Keeps the gap also to what covers the canvas. */
  #fitting(rect: Rect, gap: number, zoom: Omit<Fit, 'margin'>, covered = this.#covered): View {
    const { left, top, right, bottom } = covered;
    const kept = { left: left + gap, top: top + gap, right: right + gap, bottom: bottom + gap };
    return fitted(rect, this.size, kept, { margin: 0, ...zoom });
  }

  reveal(rect: Rect, above = VISIBLE_MARGIN): void {
    if (!this.isHeld) this.view = revealed(this.view, this.size, this.#coveredWith(above), rect);
  }
}
