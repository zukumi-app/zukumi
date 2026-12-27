import type { Point, Rect } from '@zukumi/model';

interface Size {
  readonly width: number;
  readonly height: number;
}

/** Distance to the edge of the canvas and to the pin. */
const edge = 12;
const gap = 8;
/** What a pin takes up, from its tip to the upper right. */
const pin: Size = { width: 32, height: 28 };

/**
 * Beside the pin, on the right if there is room. Stays within the area also when the pin leaves it,
 * so that nobody loses sight of what they are writing.
 */
export function cardPlace(tip: Point, card: Size, area: Rect): Point {
  const right = tip.x + pin.width + gap;
  const left = tip.x - gap - card.width;
  const fitsRight = right + card.width + edge <= area.x + area.width;
  return {
    x: within(fitsRight || left < area.x + edge ? right : left, card.width, area.x, area.width),
    y: within(tip.y - pin.height, card.height, area.y, area.height),
  };
}

function within(start: number, length: number, from: number, space: number): number {
  return Math.max(from + edge, Math.min(start, from + space - length - edge));
}
