import type { Id, Point, Rect, SearchHit } from '@zukumi/model';
import type { Fit, View } from '../camera/view.ts';
import type { CameraControl } from '../contract.ts';
import { union } from '../geometry.ts';
import { later } from '../later/index.ts';
import type { BoardParts } from './board-parts.ts';

const FIT_ALL: Fit = { margin: 90, maxZoom: 1 };
const FIT_SELECTION: Fit = { margin: 120, maxZoom: 1.5 };

type Target = 'all' | 'selection' | readonly Id[];

/** Moves the view on behalf of the page. */
export class BoardCamera implements CameraControl {
  readonly #board: BoardParts;

  constructor(board: BoardParts) {
    this.#board = board;
  }

  get view(): View {
    return this.#board.viewport.camera.view;
  }

  readonly jumpTo = (view: View): void => {
    this.#board.viewport.camera.view = view;
    this.#board.request();
  };

  readonly zoomBy = (factor: number, anchor: Point = this.#middle): void => {
    this.#board.viewport.camera.zoom(factor, anchor);
    this.#board.request();
  };

  readonly resetZoom = (): void => {
    this.zoomBy(1 / this.view.zoom);
  };

  readonly show = (target: Target): void => {
    const rect = this.#rectOf(target);
    if (rect === null) return;
    this.#board.viewport.camera.fit(rect, target === 'all' ? FIT_ALL : FIT_SELECTION);
    this.#board.request();
  };

  readonly fill = (object: Id): void => {
    const rect = this.#rectOf([object]);
    if (rect === null) return;
    this.#board.viewport.camera.fill(rect);
    this.#board.request();
  };

  readonly include = (ids: readonly Id[], above?: number): void => {
    const rect = this.#rectOf(ids);
    if (rect === null) return;
    this.#board.viewport.camera.include(rect, FIT_SELECTION.maxZoom, above);
    this.#board.request();
  };

  readonly showHit = (hit: SearchHit): void => {
    const { scene, viewport } = this.#board;
    const { camera } = viewport;
    const entry = scene.shownFor(hit.object);
    if (entry === undefined) return;
    const { rect, fit } = later().viewOfHit(hit, entry, scene, camera.view.zoom);
    if (fit !== null) camera.fit(rect, fit);
    // Who finds a word wants to read what stands around it.
    if (camera.hasRoomFor(entry.rect)) camera.reveal(entry.rect);
    else camera.include(rect, FIT_SELECTION.maxZoom);
    this.#board.request();
  };

  readonly ensureVisible = (target: Id | Rect, above?: number): void => {
    const reveal = (): void => {
      const rect = typeof target === 'string' ? this.#rectOf([target]) : target;
      if (rect === null) return;
      this.#board.viewport.camera.reveal(rect, above);
      this.#board.request();
    };
    if (this.#board.scene.isBehind) this.#board.whenCaughtUp.push(reveal);
    else reveal();
  };

  get #middle(): Point {
    const { width, height } = this.#board.viewport.camera.size;
    return { x: width / 2, y: height / 2 };
  }

  #rectOf(target: Target): Rect | null {
    const { scene, selection, previews } = this.#board;
    if (target === 'all') return scene.contentBounds();
    const ids = target === 'selection' ? selection.ids : target;
    const { places } = previews.announced;
    return union(ids.flatMap((id) => places.get(id) ?? scene.shownFor(id)?.rect ?? []));
  }
}
