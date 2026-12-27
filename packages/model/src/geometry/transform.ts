import type { Point, Rect } from '../base.ts';
import type { Side } from './shape-paths.ts';

/** A rectangle and its angle. Position and size are those before turning. */
export interface TurnedRect extends Rect {
  /** Degrees, clockwise. */
  readonly rotation: number;
  /** The middle, or the top left corner for text whose height follows from its content. */
  readonly turnsAround: 'center' | 'origin';
}

export type Handle = Side | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

interface Size {
  readonly width: number;
  readonly height: number;
}

export interface ResizeLimits {
  readonly keepsRatio: boolean;
  readonly least: Size;
  readonly most: Size;
}

/** Side of the rectangle a handle moves: 1 for right and bottom, 0 if it leaves the axis alone. */
const directions: Readonly<Record<Handle, Point>> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  'top-left': { x: -1, y: -1 },
  'top-right': { x: 1, y: -1 },
  'bottom-left': { x: -1, y: 1 },
  'bottom-right': { x: 1, y: 1 },
};

const SNAP_ANGLE = 45;
const SNAP_REACH = 3;
const STEP_ANGLE = 15;

export function turnPoint(point: Point, around: Point, degrees: number): Point {
  const angle = (degrees * Math.PI) / 180;
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  const [x, y] = [point.x - around.x, point.y - around.y];
  return { x: around.x + x * cos - y * sin, y: around.y + x * sin + y * cos };
}

/** Clockwise from the corner that is top left before turning. */
export function cornersOf(rect: TurnedRect): [Point, Point, Point, Point] {
  return [
    placeOf(rect, { x: 0, y: 0 }),
    placeOf(rect, { x: 1, y: 0 }),
    placeOf(rect, { x: 1, y: 1 }),
    placeOf(rect, { x: 0, y: 1 }),
  ];
}

/** Smallest upright rectangle around the turned one. */
export function outerRectOf(rect: TurnedRect): Rect {
  const corners = cornersOf(rect);
  const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Edges belong to the rectangle. */
export function isInTurnedRect(rect: TurnedRect, point: Point): boolean {
  const { x, y } = turnPoint(point, pivotOf(rect), -rect.rotation);
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

/** Moves a handle to a point of the board. The opposite corner or edge stays where it is. */
export function resizedTo(
  rect: TurnedRect,
  handle: Handle,
  to: Point,
  limits: ResizeLimits,
): TurnedRect {
  const direction = directions[handle];
  const opposite = { x: (1 - direction.x) / 2, y: (1 - direction.y) / 2 };
  const fixed = placeOf(rect, opposite);
  const target = turnPoint(to, fixed, -rect.rotation);
  const wanted = {
    width: (target.x - fixed.x) * direction.x,
    height: (target.y - fixed.y) * direction.y,
  };
  const size = limits.keepsRatio
    ? scaledSize(rect, wanted, direction, limits)
    : {
        width:
          direction.x === 0
            ? rect.width
            : clamp(wanted.width, limits.least.width, limits.most.width),
        height:
          direction.y === 0
            ? rect.height
            : clamp(wanted.height, limits.least.height, limits.most.height),
      };
  const shift = placeOf({ ...rect, ...size, x: 0, y: 0 }, opposite);
  return { ...rect, ...size, x: fixed.x - shift.x, y: fixed.y - shift.y };
}

/** Close to a multiple of 45 degrees the angle becomes exactly that. */
export function snapAngle(degrees: number): number {
  const nearest = Math.round(degrees / SNAP_ANGLE) * SNAP_ANGLE;
  return fullTurn(Math.abs(degrees - nearest) <= SNAP_REACH ? nearest : degrees);
}

/** The nearest multiple of 15 degrees. */
export function stepAngle(degrees: number): number {
  return fullTurn(Math.round(degrees / STEP_ANGLE) * STEP_ANGLE);
}

/** From 0 up to, but not including 360. */
function fullTurn(degrees: number): number {
  return degrees - 360 * Math.floor(degrees / 360);
}

/** The size nearest to the wanted one among those with the same ratio. */
function scaledSize(
  rect: Rect,
  wanted: Size,
  direction: Point,
  { least, most }: ResizeLimits,
): Size {
  const { width, height } = rect;
  const [weightX, weightY] = [Math.abs(direction.x), Math.abs(direction.y)];
  const factor = clamp(
    (weightX * wanted.width * width + weightY * wanted.height * height) /
      (weightX * width ** 2 + weightY * height ** 2),
    Math.max(least.width / width, least.height / height),
    Math.min(most.width / width, most.height / height),
  );
  return { width: width * factor, height: height * factor };
}

/** Point of the board for a place given as shares of width and height. */
export function placeOf(rect: TurnedRect, share: Point): Point {
  const place = { x: rect.x + share.x * rect.width, y: rect.y + share.y * rect.height };
  return turnPoint(place, pivotOf(rect), rect.rotation);
}

function pivotOf({ x, y, width, height, turnsAround }: TurnedRect): Point {
  return turnsAround === 'origin' ? { x, y } : { x: x + width / 2, y: y + height / 2 };
}

function clamp(value: number, least: number, most: number): number {
  return Math.min(most, Math.max(least, value));
}
