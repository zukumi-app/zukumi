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
  webGpu: EngineState['webGpu'] = 'off';
  /** Whether the browser can measure and draw text. Without it there is no canvas at all. */
  readonly hasText: boolean;
  readonly #stage: Stage;
  readonly #onChange: () => void;
  readonly #loadMedia: LoadMedia;
  readonly #pages: number;
  /** Null once nobody shows the board any more. */
  #canvas: Pick<BoardCanvas, 'remove'> | null = null;
  #surface: Surface | null = null;
  #painter: Painter | null = null;
  /** As long as the surface, because it knows which pictures lie there. */
  #pictures: Pictures | null = null;
  #measure: TextMeasure | null = null;
  #pixels = { width: 1, height: 1 };
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Changes with every wish, so that an answer to an earlier one is noticed. */
  #wish = 0;
  /** Removes the canvas from before, which is seen until the present one has a picture. */
  #removeFormer: (() => void) | null = null;

  constructor(stage: Stage, loadMedia: LoadMedia, onChange: () => void) {
    this.#stage = stage;
    this.#onChange = onChange;
    this.#loadMedia = loadMedia;
    this.hasText = textContext(stage.letters.canvas) !== null;
    this.#pages = pagesFor(stage.window);
    this.#start();
  }

  /** The board stays up while WebGPU starts, and when it fails. After that it is not tried again. */
  preferWebGpu(isWanted: boolean): void {
    const isInUse = this.webGpu === 'starting' || this.webGpu === 'on';
    if (this.webGpu === 'failed' || isWanted === isInUse || !this.hasText) return;
    if (isWanted) void this.#startWebGpu();
    else this.#leaveWebGpu('off');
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
    try {
      return this.#draw(picture);
    } catch (error) {
      if (this.webGpu !== 'on') throw error;
      reportError(error);
      this.#leaveWebGpu('failed');
      return this.#draw(picture);
    }
  }

  #draw(picture: Picture): boolean {
    if (this.#painter === null) return false;
    if (this.#removeFormer === null) return this.#painter.paint(picture);
    // The first picture is complete, so that nobody sees the change.
    const isWaiting = this.#painter.paint({ ...picture, textBudget: Infinity });
    this.#dropFormer();
    return isWaiting;
  }

  destroy(): void {
    clearTimeout(this.#timer);
    // Whatever the browser still tells about the canvas concerns nobody any more.
    this.#canvas = null;
    this.#wish += 1;
    this.#dropFormer();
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

  async #startWebGpu(): Promise<void> {
    this.webGpu = 'starting';
    this.#wish += 1;
    const wish = this.#wish;
    const opened = await this.#stage.openGpu(this.#pages);
    if (wish !== this.#wish) {
      opened?.surface.destroy();
      opened?.canvas.remove();
      return;
    }
    if (opened === null) {
      this.webGpu = 'failed';
      this.#onChange();
      return;
    }
    this.webGpu = 'on';
    this.#keepFormer();
    this.#canvas = opened.canvas;
    this.#use(opened.surface);
    await opened.lost;
    if (wish === this.#wish) this.#leaveWebGpu('failed');
  }

  #leaveWebGpu(result: 'off' | 'failed'): void {
    this.#wish += 1;
    const wasOn = this.webGpu === 'on';
    this.webGpu = result;
    if (!wasOn) return;
    this.#keepFormer();
    this.#start();
  }

  #keepFormer(): void {
    clearTimeout(this.#timer);
    this.#dropFormer();
    const [canvas, surface] = [this.#canvas, this.#surface];
    this.#removeFormer = () => {
      surface?.destroy();
      canvas?.remove();
    };
    this.#forget();
  }

  #dropFormer(): void {
    this.#removeFormer?.();
    this.#removeFormer = null;
  }

  #start(): void {
    const canvas = this.#stage.addCanvas();
    this.#canvas = canvas;
    watchCanvas(canvas, {
      onLost: () => {
        if (canvas !== this.#canvas) return;
        clearTimeout(this.#timer);
        this.#forget();
        this.status = 'restoring';
        this.#timer = setTimeout(() => {
          canvas.remove();
          this.#start();
        }, LONGEST_WAIT_FOR_CONTEXT);
        this.#onChange();
      },
      onRestored: () => {
        if (canvas === this.#canvas) this.#startOn(canvas);
      },
    });
    this.#startOn(canvas);
  }

  #startOn(canvas: BoardCanvas): void {
    clearTimeout(this.#timer);
    this.#forget();
    const onUnexplained = (): void => {
      this.#giveUpUnlessLost();
    };
    this.#use(this.hasText ? createSurface(canvas, this.#pages, onUnexplained) : null);
  }

  /** News of a loss ends the wait. Without it the canvas would stay empty, and nobody would know. */
  #giveUpUnlessLost(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      reportError(new Error('The graphics card refused the shaders without a reason.'));
      this.#surface?.destroy();
      this.#forget();
      this.#use(null);
    }, LONGEST_WAIT_FOR_CONTEXT);
  }

  #use(surface: Surface | null): void {
    this.#surface = surface;
    surface?.resize(this.#pixels.width, this.#pixels.height);
    this.status = surface === null ? 'unavailable' : 'ok';
    // Nothing will ever take its place, and an old picture would look like the board.
    if (surface === null) this.#dropFormer();
    this.#prepare();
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
