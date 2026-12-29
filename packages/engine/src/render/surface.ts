import type { Point } from '@zukumi/model';
import type { Run } from './instances.ts';
import type { Palette } from './palette.ts';
import type { AnyCanvas } from './pencil.ts';
import type { PixelView } from './text-atlas.ts';

/** Pixels the browser can hand over, with their size. */
export type PictureSource = ImageBitmap | AnyCanvas;

/** Whether paper lies flat, or its lower corners stand off the board. */
export type Paper = 'flat' | 'raised';

/** Rectangles that move together. */
export interface Pass {
  /** Under which the rectangles were handed over. */
  readonly key: string;
  /** Where the origin of the rectangles lies, in device pixels. */
  readonly offset: Point;
  /** How strong the shadow of paper is, from 0 on the board to 1 in the hand. */
  readonly lift: number;
}

/**
 * The one place that talks to the graphics card. Typed arrays go in, a picture comes out, so that
 * another graphics interface only has to replace this.
 */
export interface Surface {
  resize: (width: number, height: number) => void;
  /** The runs cover all rectangles, from bottom to top. */
  setRectangles: (key: string, data: Uint32Array<ArrayBuffer>, runs: readonly Run[]) => void;
  dropRectangles: (key: string) => void;
  putText: (
    page: number,
    spot: Point,
    source: PictureSource,
    size: { width: number; height: number },
  ) => void;
  /** Replaces the picture that was there under the same key. */
  putPicture: (key: string, source: PictureSource) => void;
  dropPicture: (key: string) => void;
  draw: (view: PixelView, palette: Palette, passes: readonly Pass[], paper: Paper) => void;
  destroy: () => void;
}

/** A surface that starts and fails on its own time. */
export interface OpenedSurface {
  readonly surface: Surface;
  /** Settles once the graphics card has forgotten everything or refuses to draw, never by itself. */
  readonly lost: Promise<void>;
}
