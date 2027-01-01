import { tokens } from '@zukumi/design';
import { z } from 'zod';

const fontSizes = { min: 8, max: 400 } as const;
export const fontSizeSchema = z.number().min(fontSizes.min).max(fontSizes.max);
/** Text of new objects, about 16 pixels high at 100 %. */
export const usualFontSize = tokens.boardObjects.text.fontSize;

/**
 * Size of single characters as a share of the size of their text. So they grow and shrink with it,
 * also where a text fits itself into its object.
 */
const shares = { min: fontSizes.min / fontSizes.max, max: fontSizes.max / fontSizes.min } as const;
export const sizeShareSchema = z.number().min(shares.min).max(shares.max);

/** The share that gives single characters this size within a text of another one. */
export function shareForSize(size: number, textSize: number): number {
  const share = Math.round((size / textSize) * 100_000) / 100_000;
  return Math.min(shares.max, Math.max(shares.min, share));
}

/** Size of characters with a share. Always whole, so that people read the size that is really there. */
export function sizeWithShare(textSize: number, share: number | null): number {
  if (share === null) return textSize;
  return Math.min(fontSizes.max, Math.max(1, Math.round(textSize * share)));
}
