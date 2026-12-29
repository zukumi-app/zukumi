import { drawEmoji, shrink } from './picture-canvas.ts';
import type { FlatCanvas } from './pencil.ts';
import type { PictureTools } from './pictures.ts';
import type { OpenedSurface, PictureSource } from './surface.ts';
import type { CardCanvas, WatchedCanvas } from './webgl-card.ts';

const FILLING = 'position:absolute;inset:0;width:100%;height:100%;';

/** A canvas that shows the board. */
export interface BoardCanvas extends CardCanvas, WatchedCanvas {
  readonly remove: () => void;
}

/** A canvas together with what draws on it. */
export interface OpenedCanvas extends OpenedSurface {
  readonly canvas: Pick<BoardCanvas, 'remove'>;
}

/** The part of the page that the canvases lie in. */
export interface Stage extends Pick<PictureTools, 'drawEmoji' | 'shrink'> {
  /** Where texts are drawn before they go to the graphics card, and the same as a picture. */
  readonly letters: { readonly canvas: FlatCanvas; readonly picture: PictureSource };
  /** Null for a page that nobody sees. */
  readonly window: {
    readonly devicePixelRatio: number;
    readonly screen: { readonly width: number; readonly height: number };
  } | null;
  /** Below the others, so that they are seen until it has a picture of its own. */
  readonly addCanvas: () => BoardCanvas;
  /** A canvas that WebGPU draws on. Null if this browser cannot, or not in time. */
  readonly openGpu: (pages: number) => Promise<OpenedCanvas | null>;
  readonly remove: () => void;
}

export function createStage(root: HTMLElement): Stage {
  const { ownerDocument: document } = root;
  const layer = document.createElement('div');
  // Letters look the same in the writing field and on the canvas only with the same smoothing.
  layer.style.cssText = `${FILLING}-webkit-font-smoothing:antialiased;`;
  layer.setAttribute('aria-hidden', 'true');
  const letters = document.createElement('canvas');
  letters.style.cssText = 'position:absolute;visibility:hidden;width:1px;height:1px;';
  layer.append(letters);
  root.append(layer);
  const addCanvas = (): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = `${FILLING}display:block;`;
    layer.prepend(canvas);
    return canvas;
  };
  return {
    letters: { canvas: letters, picture: letters },
    window: document.defaultView,
    addCanvas,
    openGpu: async (pages) => {
      const canvas = addCanvas();
      const opened = await openOn(canvas, pages);
      if (opened !== null) return { ...opened, canvas };
      canvas.remove();
      return null;
    },
    remove: () => {
      layer.remove();
    },
    drawEmoji: (emoji) => drawEmoji(document, emoji),
    shrink: (source, width, height) => shrink(document, source, width, height),
  };
}

/** Few people use it, so nobody else loads it. */
async function openOn(canvas: HTMLCanvasElement, pages: number): Promise<OpenedSurface | null> {
  try {
    const { openOnCanvas } = await import('./gpu/canvas-target.ts');
    return await openOnCanvas(canvas, pages);
  } catch {
    // The board goes on with what it has. The state of the canvas tells that this one is missing.
    return null;
  }
}
