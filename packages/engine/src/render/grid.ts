import type { Point } from '@zukumi/model';
import type { PixelView } from './text-atlas.ts';

/** Dots stand this far apart at 100 %, and between half and all of it on the screen. */
const SPACING = 64;

/** What a renderer needs to draw the dots of the board. Device pixels. */
export interface Grid {
  /** Distance of the finer dots. The coarser ones stand twice as far apart. */
  readonly spacing: number;
  /** How strong the finer dots are, from 0 to 1. */
  readonly finerDots: number;
  /** Where a dot stands, close to the upper left corner of the canvas. */
  readonly offset: Point;
}

export function gridOf({ scale, pixelRatio, origin }: PixelView): Grid {
  const level = Math.ceil(Math.log2(0.5 / (scale / pixelRatio)));
  const spacing = SPACING * 2 ** level * scale;
  // Only the rest of a period matters. The full position is too large for the shader.
  const period = 2 * spacing;
  return {
    spacing,
    // Finer dots fade away shortly before the next coarser level takes over.
    finerDots: Math.min(1, (spacing / pixelRatio / SPACING - 0.5) * 8),
    offset: { x: origin.x % period, y: origin.y % period },
  };
}
