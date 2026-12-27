import type { BoardObject } from '@zukumi/model';
import { viewOf } from '../kinds/index.ts';

/** Board units, like everything about badges: plates belong to their object and grow with the zoom. */
export const badgeHeight = 24;

/** How far a badge lies on an object: by half, unless it would cover words at the lower edge. */
export function insetOn(object: BoardObject): number {
  return Math.min(badgeHeight / 2, viewOf(object).roomBelowWords?.(object) ?? Infinity);
}

/** How far a badge stands out below an object. */
export function reachBelow(object: BoardObject): number {
  return badgeHeight - insetOn(object);
}
