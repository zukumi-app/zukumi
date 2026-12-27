import type { Rect } from '@zukumi/model';
import type { Size } from '../geometry.ts';

export const pictureScales = [1, 2, 3] as const;
export type PictureScale = (typeof pictureScales)[number];

/** What every browser can draw at once. */
const MOST_PIXELS = 16_000_000;
const LONGEST_SIDE = 16_000;

/** Pixels of a picture. Large parts of the board get fewer than the scale asks for. */
export function pictureSize(view: Rect, scale: number): Size & { readonly scale: number } {
  const { width, height } = view;
  const most = Math.min(
    Math.sqrt(MOST_PIXELS / (width * height)),
    LONGEST_SIDE / Math.max(width, height),
  );
  const possible = Math.min(scale, most);
  return {
    width: Math.max(1, Math.floor(width * possible)),
    height: Math.max(1, Math.floor(height * possible)),
    scale: possible,
  };
}

/** The scales that yield different pictures. The largest one that is possible comes last. */
export function usefulScales(view: Rect): PictureScale[] {
  return pictureScales.filter((scale) => scale === 1 || pictureSize(view, scale).scale > scale - 1);
}
