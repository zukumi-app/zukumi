import type { EngineState } from '../contract.ts';
import { clamp } from '../geometry.ts';
import type { TextMeasure } from '../text/index.ts';
import { Painter, type Picture } from './painter.ts';
import { drawEmoji, shrink } from './picture-canvas.ts';
import { type LoadMedia, Pictures } from './pictures.ts';
import type { Surface } from './surface.ts';
import { PAGE_SIDE, TextAtlas, textContext } from './text-atlas.ts';
import { createSurface, watchCanvas } from './webgl.ts';

/** A canvas that does not get its context back by itself is replaced after this time. */
const LONGEST_WAIT_FOR_CONTEXT = 500;
const FILLING = 'position:absolute;inset:0;width:100%;height:100%;';
/** Text pages for this many screens: after zooming, old and new pictures exist side by side. */
const SCREENS_OF_TEXT = 2.5;

/** The canvas and everything on the graphics card. Survives the loss of either. */
export class Graphics {
  status: EngineState['graphics'] = 'ok';
  /** Whether the browser can measure and draw text. Without it there is no canvas at all. */
  readonly hasText: boolean;
  readonly #layer: HTMLElement;
  readonly #textCanvas: HTMLCanvasElement;
  readonly #onChange: () => void;
  readonly #loadMedia: LoadMedia;
  readonly #pages: number;
  #canvas: HTMLCanvasElement;
  #surface: Surface | null = null;
  #painter: Painter | null = null;
  #measure: TextMeasure | null = null;
  #pixels = { width: 1, height: 1 };
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(root: HTMLElement, loadMedia: LoadMedia, onChange: () => void) {
    const document = root.ownerDocument;
    this.#onChange = onChange;
    this.#loadMedia = loadMedia;
    // Letters look the same in the writing field and on the canvas only with the same smoothing.
    this.#layer = document.createElement('div');
    this.#layer.style.cssText = `${FILLING}-webkit-font-smoothing:antialiased;`;
    this.#layer.setAttribute('aria-hidden', 'true');
    this.#textCanvas = document.createElement('canvas');
    this.#textCanvas.style.cssText = 'position:absolute;visibility:hidden;width:1px;height:1px;';
    this.#layer.append(this.#textCanvas);
    this.hasText = textContext(this.#textCanvas) !== null;
    root.append(this.#layer);
    this.#pages = pagesFor(document.defaultView);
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
    this.#surface?.destroy();
    this.#layer.remove();
  }

  #createCanvas(): HTMLCanvasElement {
    const canvas = this.#layer.ownerDocument.createElement('canvas');
    canvas.style.cssText = `${FILLING}display:block;`;
    watchCanvas(canvas, {
      onLost: () => {
        if (canvas !== this.#canvas) return;
        this.#surface = null;
        this.#painter = null;
        this.status = 'restoring';
        this.#timer = setTimeout(() => {
          this.#canvas.remove();
          this.#canvas = this.#createCanvas();
          this.#start();
        }, LONGEST_WAIT_FOR_CONTEXT);
        this.#onChange();
      },
      onRestored: () => {
        if (canvas === this.#canvas) this.#start();
      },
    });
    this.#layer.append(canvas);
    return canvas;
  }

  #start(): void {
    clearTimeout(this.#timer);
    this.#surface = this.hasText ? createSurface(this.#canvas, this.#pages) : null;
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
    const atlas = new TextAtlas(
      this.#textCanvas,
      this.#measure,
      this.#pages,
      (page, spot, source, size) => {
        surface.putText(page, spot, source, size);
      },
    );
    const document = this.#layer.ownerDocument;
    const pictures = new Pictures(surface, {
      loadMedia: this.#loadMedia,
      drawEmoji: (emoji) => drawEmoji(document, emoji),
      shrink: (source, width, height) => shrink(document, source, width, height),
      onArrival: () => {
        this.#onChange();
      },
    });
    this.#painter = new Painter(surface, atlas, pictures);
  }
}

function pagesFor(window: Window | null): number {
  if (window === null) return 3;
  const { width, height } = window.screen;
  const pixels = width * height * window.devicePixelRatio ** 2;
  return clamp(Math.ceil((pixels * SCREENS_OF_TEXT) / PAGE_SIDE ** 2), 3, 8);
}
