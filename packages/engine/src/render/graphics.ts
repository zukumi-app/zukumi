import type { EngineState } from '../contract.ts';
import { clamp } from '../geometry.ts';
import type { TextMeasure } from '../text/index.ts';
import { Painter, type Picture } from './painter.ts';
import { type LoadMedia, Pictures } from './pictures.ts';
import type { BoardCanvas, Stage } from './stage.ts';
import type { Surface } from './surface.ts';
import { PAGE_SIDE, TextAtlas, textContext } from './text-atlas.ts';
import { createSurface, watchCanvas } from './webgl.ts';

/** A canvas that does not get its context back by itself is replaced after this time. */
const LONGEST_WAIT_FOR_CONTEXT = 500;
/** Text pages for this many screens: after zooming, old and new pictures exist side by side. */
const SCREENS_OF_TEXT = 2.5;

/** The canvas and everything on the graphics card. Survives the loss of either. */
export class Graphics {
  status: EngineState['graphics'] = 'ok';
  /** Whether the browser can measure and draw text. Without it there is no canvas at all. */
  readonly hasText: boolean;
  readonly #stage: Stage;
  readonly #onChange: () => void;
  readonly #loadMedia: LoadMedia;
  readonly #pages: number;
  /** Null once nobody shows the board any more. */
  #canvas: BoardCanvas | null;
  #surface: Surface | null = null;
  #painter: Painter | null = null;
  /** As long as the surface, because it knows which pictures lie there. */
  #pictures: Pictures | null = null;
  #measure: TextMeasure | null = null;
  #pixels = { width: 1, height: 1 };
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(stage: Stage, loadMedia: LoadMedia, onChange: () => void) {
    this.#stage = stage;
    this.#onChange = onChange;
    this.#loadMedia = loadMedia;
    this.hasText = textContext(stage.letters.canvas) !== null;
    this.#pages = pagesFor(stage.window);
    this.#canvas = this.#createCanvas();
    this.#start();
  }

  /** Texts are measured and drawn with the same settings. */
  setMeasure(measure: TextMeasure): void {
    this.#measure = measure;
    this.#prepare();
  }

  /** Returns whether the canvas has a new size, and is empty therefore. */
  resize(width: number, height: number): boolean {
    if (width === this.#pixels.width && height === this.#pixels.height) return false;
    this.#pixels = { width, height };
    this.#surface?.resize(width, height);
    this.#painter?.forget();
    return true;
  }

  /** Returns whether some texts still wait for a better picture. */
  paint(picture: Picture): boolean {
    return this.#painter?.paint(picture) ?? false;
  }

  destroy(): void {
    clearTimeout(this.#timer);
    // Whatever the browser still tells about the canvas concerns nobody any more.
    this.#canvas = null;
    this.#surface?.destroy();
    this.#forget();
    this.#stage.remove();
  }

  #forget(): void {
    this.#pictures?.stop();
    this.#surface = null;
    this.#painter = null;
    this.#pictures = null;
  }

  #createCanvas(): BoardCanvas {
    const canvas = this.#stage.addCanvas();
    watchCanvas(canvas, {
      onLost: () => {
        if (canvas !== this.#canvas) return;
        this.#forget();
        this.status = 'restoring';
        this.#timer = setTimeout(() => {
          canvas.remove();
          this.#canvas = this.#createCanvas();
          this.#start();
        }, LONGEST_WAIT_FOR_CONTEXT);
        this.#onChange();
      },
      onRestored: () => {
        if (canvas === this.#canvas) this.#start();
      },
    });
    return canvas;
  }

  #start(): void {
    clearTimeout(this.#timer);
    this.#forget();
    this.#surface =
      this.hasText && this.#canvas !== null ? createSurface(this.#canvas, this.#pages) : null;
    if (this.#surface === null) {
      this.status = 'unavailable';
    } else {
      this.#surface.resize(this.#pixels.width, this.#pixels.height);
      this.status = 'ok';
      this.#prepare();
    }
    this.#onChange();
  }

  #prepare(): void {
    const surface = this.#surface;
    if (surface === null || this.#measure === null) return;
    const { canvas, picture } = this.#stage.letters;
    const atlas = new TextAtlas(canvas, this.#measure, this.#pages, (page, spot, size) => {
      surface.putText(page, spot, picture, size);
    });
    this.#pictures ??= new Pictures(surface, {
      loadMedia: this.#loadMedia,
      drawEmoji: this.#stage.drawEmoji,
      shrink: this.#stage.shrink,
      onArrival: () => {
        this.#onChange();
      },
    });
    this.#painter = new Painter(surface, atlas, this.#pictures);
  }
}

function pagesFor(window: Stage['window']): number {
  if (window === null) return 3;
  const { width, height } = window.screen;
  const pixels = width * height * window.devicePixelRatio ** 2;
  return clamp(Math.ceil((pixels * SCREENS_OF_TEXT) / PAGE_SIDE ** 2), 3, 8);
}
