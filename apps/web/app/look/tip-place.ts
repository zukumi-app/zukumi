import type { Point, Rect } from '@zukumi/model';
import type { TooltipSide } from './tooltip-side';

interface Size {
  readonly width: number;
  readonly height: number;
}

const gap = 6;
const margin = 8;
const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;

/** Beside the element, on the other side if there is no room, and never beyond the page. */
export function placeTip(anchor: Rect, tip: Size, page: Size, side: TooltipSide): Point {
  const wanted = beside(anchor, tip, side);
  const other = beside(anchor, tip, opposite[side]);
  const { x, y } = !fits(wanted, tip, page, side) && fits(other, tip, page, side) ? other : wanted;
  return {
    x: Math.max(margin, Math.min(x, page.width - tip.width - margin)),
    y: Math.max(margin, Math.min(y, page.height - tip.height - margin)),
  };
}

function beside({ x, y, width, height }: Rect, tip: Size, side: TooltipSide): Point {
  const middle = { x: x + (width - tip.width) / 2, y: y + (height - tip.height) / 2 };
  switch (side) {
    case 'top':
      return { ...middle, y: y - gap - tip.height };
    case 'bottom':
      return { ...middle, y: y + height + gap };
    case 'left':
      return { ...middle, x: x - gap - tip.width };
    case 'right':
      return { ...middle, x: x + width + gap };
  }
}

function fits({ x, y }: Point, tip: Size, page: Size, side: TooltipSide): boolean {
  return side === 'top' || side === 'bottom'
    ? y >= margin && y + tip.height <= page.height - margin
    : x >= margin && x + tip.width <= page.width - margin;
}
