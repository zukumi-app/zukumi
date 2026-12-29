import type { Point, Rect } from '@zukumi/model';
import { Camera } from '../camera/camera.ts';
import { rectToScreen } from '../camera/view.ts';
import type { PixelView } from '../render/text-atlas.ts';

/** After this time without change the zoom counts as settled, and texts are redrawn sharply. */
const ZOOM_SETTLES_AFTER = 50;

/** The camera together with the pixels it looks at. */
export class Viewport {
  readonly camera = new Camera();
  pixelRatio = 1;
  #obstacles: readonly Rect[] = [];
  #shownZoom = 1;
  #zoomChangedAt = -Infinity;

  /** The same for a whole frame, or the last one before resting could still be a blurred one. */
  isZoomSettled = true;

  get obstacles(): readonly Rect[] {
    return this.#obstacles;
  }

  setObstacles(rects: readonly Rect[]): void {
    this.#obstacles = rects;
    this.camera.setObstacles(rects);
  }

  /** The top left corner stays where it is, as in every other window. */
  resize(width: number, height: number): void {
    this.camera.arrive();
    const { size: before, view } = this.camera;
    const size = { width: Math.max(1, width), height: Math.max(1, height) };
    this.camera.size = size;
    this.camera.setObstacles(this.#obstacles);
    if (before.width <= 1) return;
    this.camera.view = {
      ...view,
      center: {
        x: view.center.x + (size.width - before.width) / 2 / view.zoom,
        y: view.center.y + (size.height - before.height) / 2 / view.zoom,
      },
    };
  }

  /** Notices at the beginning of a frame whether the zoom has changed since the last one. */
  watchZoom(): void {
    const { zoom } = this.camera.view;
    const now = performance.now();
    if (zoom !== this.#shownZoom) this.#zoomChangedAt = now;
    this.#shownZoom = zoom;
    this.isZoomSettled = now - this.#zoomChangedAt >= ZOOM_SETTLES_AFTER;
  }

  /** While the zoom rests, the board lies on whole device pixels, and texts are copied unchanged. */
  get pixels(): PixelView {
    const { view, size } = this.camera;
    const { pixelRatio } = this;
    const scale = view.zoom * pixelRatio;
    const origin = {
      x: (size.width / 2) * pixelRatio - view.center.x * scale,
      y: (size.height / 2) * pixelRatio - view.center.y * scale,
    };
    return {
      scale,
      pixelRatio,
      origin: this.isZoomSettled ? { x: Math.round(origin.x), y: Math.round(origin.y) } : origin,
      width: Math.max(1, Math.round(size.width * pixelRatio)),
      height: Math.max(1, Math.round(size.height * pixelRatio)),
    };
  }

  /** The nearest offset that keeps objects on whole device pixels, so that texts stay sharp. */
  snap({ x, y }: Point): Point {
    const { scale } = this.pixels;
    return { x: Math.round(x * scale) / scale, y: Math.round(y * scale) / scale };
  }

  rectToScreen(rect: Rect): Rect {
    return rectToScreen(this.camera.view, this.camera.size, rect);
  }
}

/** Where a picture shows a point, in CSS pixels. */
export function shownAt({ scale, origin, pixelRatio }: PixelView, { x, y }: Point): Point {
  return { x: (x * scale + origin.x) / pixelRatio, y: (y * scale + origin.y) / pixelRatio };
}
