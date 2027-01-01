import type { Point, Rect } from '@zukumi/model';

export interface Size {
  readonly width: number;
  readonly height: number;
}

export const gap = 12;

/** Room for handles, connection points and the names of others, who stand above what they chose. */
export const roomAround = 36;

/** The highest bar, with buttons for fingers. */
export const mostHeight = 56;

/** What a new object needs above itself, so that its bar covers nothing of it. */
export const roomForBar = gap + mostHeight + roomAround;

export interface BarPlace extends Point {
  /** `over`: the selection fills the canvas, so that the bar has to cover something of it. */
  readonly side: 'above' | 'below' | 'over';
}

/** A button of the bar with the side on which its panel opens. */
export interface BarAnchor {
  readonly button: HTMLElement;
  readonly side: 'top' | 'bottom';
}

/** The canvas with what is in the way there. */
export interface BarRoom {
  readonly canvas: Size;
  readonly obstacles: readonly Rect[];
  readonly clicked?: Point | null;
}

/** Whether any part of the one lies in the other. A shared edge is not enough. */
export function isWithin({ x, y, width, height }: Rect, shown: Rect): boolean {
  return (
    x < shown.x + shown.width &&
    y < shown.y + shown.height &&
    x + width > shown.x &&
    y + height > shown.y
  );
}

/** What lies around a selected line, on the canvas. */
export interface LineRoom {
  /** Its middle, as large as the label. */
  readonly middle: Rect;
  /** All of the line with what is written on it. */
  readonly outline: Rect;
  /** The objects it connects, or the places where it ends without one. */
  readonly ends: readonly Rect[];
  /** Runs from top to bottom rather than from side to side. */
  readonly isUpright: boolean;
}

/** Whether there is less than the usual distance between them. */
export function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}
