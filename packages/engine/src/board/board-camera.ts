import type { Id, Point, Rect, SearchHit } from '@zukumi/model';
import { fullSize } from '@zukumi/model/service';
import type { Fit, View } from '../camera/view.ts';
import type { CameraControl } from '../contract.ts';
import { union } from '../geometry.ts';
import { later } from '../later/index.ts';
import type { BoardParts } from './board-parts.ts';

const FIT_ALL: Fit = { margin: 90, maxZoom: fullSize };
const FIT_SELECTION: Fit = { margin: 120, maxZoom: 1.5 * fullSize };

type Target = 'all' | 'selection' | readonly Id[];

/** What moving the view depends on. */
type Around = Pick<
  BoardParts,
  | 'laterWork'
  | 'previews'
  | 'request'
  | 'scene'
  | 'selection'
  | 'settings'
  | 'viewport'
  | 'whenCaughtUp'
> & {
  readonly host: { readonly ownerDocument: Pick<Document, 'hidden'> };
  readonly interaction: { readonly isActive: boolean };
};

/** Moves the view on behalf of the page. It glides to another place, so that nobody has to look for it. */
export class BoardCamera implements CameraControl {
  readonly #board: Around;
  readonly #isWriting: () => boolean;
  #isAtOnce = false;

  constructor(board: Around, isWriting: () => boolean) {
    this.#board = board;
    this.#isWriting = isWriting;
  }

  get view(): View {
    return this.#board.viewport.camera.goal;
  }

  readonly jumpTo = (view: View): void => {
    this.#board.viewport.camera.view = view;
    this.#board.request();
  };

  readonly glideTo = (view: View): void => {
    this.#move(() => {
      this.#board.viewport.camera.view = view;
    });
  };

  /** Moves a place into the middle, below a dragging hand without delay. */
  readonly look = (center: Point, isDragged: boolean): void => {
    const view = { ...this.view, center };
    if (isDragged) this.jumpTo(view);
    else this.glideTo(view);
  };

  /** For whoever walks through the objects with the keyboard. */
  reveal(object: Id): void {
    this.atOnce(() => {
      this.ensureVisible(object);
    });
  }

  readonly atOnce = (move: () => void): void => {
    const before = this.#isAtOnce;
    this.#isAtOnce = true;
    try {
      move();
    } finally {
      this.#isAtOnce = before;
    }
  };

  readonly zoomBy = (factor: number, anchor: Point = this.#middle): void => {
    const { camera } = this.#board.viewport;
    const zoom = (): void => {
      camera.zoom(factor, anchor);
    };
    // A single step is no journey, but it may join one.
    if (camera.goal === camera.view)
      this.atOnce(() => {
        this.#move(zoom);
      });
    else this.#move(zoom);
  };

  readonly resetZoom = (): void => {
    const { camera } = this.#board.viewport;
    this.#move(() => {
      camera.zoom(fullSize / camera.view.zoom, this.#middle);
    });
  };

  readonly show = (target: Target): void => {
    const rect = this.#rectOf(target);
    if (rect === null) return;
    this.#move(() => {
      this.#board.viewport.camera.fit(rect, target === 'all' ? FIT_ALL : FIT_SELECTION);
    });
  };

  readonly fill = (object: Id): void => {
    const rect = this.#rectOf([object]);
    if (rect === null) return;
    this.#move(() => {
      this.#board.viewport.camera.fill(rect);
    });
  };

  readonly include = (ids: readonly Id[], above?: number): void => {
    const rect = this.#rectOf(ids);
    if (rect === null) return;
    this.#move(() => {
      this.#board.viewport.camera.include(rect, FIT_SELECTION.maxZoom, above);
    });
  };

  readonly showHit = (hit: SearchHit): void => {
    const { scene, viewport } = this.#board;
    const { camera } = viewport;
    const entry = scene.shownFor(hit.object);
    if (entry === undefined) return;
    this.#move(() => {
      const { rect, fit } = later().viewOfHit(hit, entry, scene, camera.view.zoom);
      if (fit !== null) camera.fit(rect, fit);
      // Who finds a word wants to read what stands around it.
      if (camera.hasRoomFor(entry.rect)) camera.reveal(entry.rect);
      else camera.include(rect, FIT_SELECTION.maxZoom);
    });
  };

  readonly ensureVisible = (target: Id | Rect, above?: number): void => {
    const isAtOnce = this.#isAtOnce;
    const reveal = (): void => {
      const rect = typeof target === 'string' ? this.#rectOf([target]) : target;
      if (rect === null) return;
      const move = (): void => {
        this.#move(() => {
          this.#board.viewport.camera.reveal(rect, above);
        });
      };
      if (isAtOnce) this.atOnce(move);
      else move();
    };
    if (this.#board.scene.isBehind) this.#board.whenCaughtUp.push(reveal);
    else reveal();
  };

  #move(change: () => void): void {
    const { camera } = this.#board.viewport;
    // Before the way there can be worked out, the view jumps rather than waits.
    const work = this.#mayGlide ? this.#board.laterWork.ready : null;
    if (work !== null) camera.glide(change, work.glideBetween);
    else {
      camera.arrive();
      change();
    }
    this.#board.request();
  }

  /** A hidden page gets no pictures, and nothing slips away below a hand or a text. */
  get #mayGlide(): boolean {
    const { settings, host, interaction } = this.#board;
    if (this.#isAtOnce || settings.reducedMotion || host.ownerDocument.hidden) return false;
    return !interaction.isActive && !this.#isWriting();
  }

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
