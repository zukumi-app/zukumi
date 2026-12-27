import type { Point, Rect } from '@zukumi/model';

export type Side = 'left' | 'top' | 'right' | 'bottom';

/** The rectangle with these two corners, whichever way it was drawn. */
export function between(first: Point, second: Point): Rect {
  return {
    x: Math.min(first.x, second.x),
    y: Math.min(first.y, second.y),
    width: Math.abs(first.x - second.x),
    height: Math.abs(first.y - second.y),
  };
}

export function moved(rect: Rect, by: Point): Rect {
  return { ...rect, x: rect.x + by.x, y: rect.y + by.y };
}

/** Moves the chosen sides to a place. They never get closer to the opposite ones than allowed. */
export function withSides(rect: Rect, chosen: readonly Side[], to: Point, least: number): Rect {
  let { x: left, y: top } = rect;
  let [right, bottom] = [left + rect.width, top + rect.height];
  if (chosen.includes('left')) left = Math.min(to.x, right - least);
  if (chosen.includes('right')) right = Math.max(to.x, left + least);
  if (chosen.includes('top')) top = Math.min(to.y, bottom - least);
  if (chosen.includes('bottom')) bottom = Math.max(to.y, top + least);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Half as wide and high as what is visible, in its middle. The keyboard begins with it. */
export function middleOf({ x, y, width, height }: Rect): Rect {
  return { x: x + width / 4, y: y + height / 4, width: width / 2, height: height / 2 };
}
