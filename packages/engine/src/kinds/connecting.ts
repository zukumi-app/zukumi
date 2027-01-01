import {
  connectionPoints,
  kinds,
  roomForName,
  type BoardObject,
  type Point,
  type ShapeVariant,
  type Side,
  type TurnedRect,
} from '@zukumi/model';
import { clamp, type Matrix, transformed } from '../geometry.ts';

export const SIDES: readonly [Side, ...Side[]] = ['top', 'right', 'bottom', 'left'];

export const oppositeOf: Readonly<Record<Side, Side>> = {
  top: 'bottom',
  right: 'left',
  bottom: 'top',
  left: 'right',
};

const outwards: Readonly<Record<Side, Point>> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
};

/** An object as it lies on the board. */
export interface Placed {
  readonly object: BoardObject;
  readonly box: TurnedRect;
  readonly matrix: Matrix;
}

export function canConnect({ kind }: BoardObject): boolean {
  return kinds[kind].abilities.connectable;
}

/** The outline that connectors touch. Everything that is no shape has one like a rectangle. */
export function outlineOf(object: BoardObject): ShapeVariant {
  return object.kind === 'shape' ? object.props.variant : 'rectangle';
}

/**
 * Where a connector touches the middle of a side, as shares of width and height. Without the limits,
 * rounding could place it a hair outside, which the server would refuse.
 */
export function anchorOf({ object, box }: Placed, side: Side): Point {
  const { width, height } = box;
  const { x, y } = connectionPoints(outlineOf(object), width, height)[side];
  return { x: clamp(x / width, 0, 1), y: clamp(y / height, 0, 1) };
}

/** The same place on the board. */
export function contactOf(placed: Placed, side: Side): Point {
  const { x, y } = anchorOf(placed, side);
  const { width, height } = placed.box;
  const below = side === 'bottom' ? roomForName(placed.object.kind) : 0;
  return transformed(placed.matrix, { x: x * width, y: y * height + below });
}

/** In front of the middle of a side, where neither the outline nor a handle is in the way. */
export function placeBeside({ box, matrix }: Placed, side: Side, distance: number): Point {
  const { x, y } = outwards[side];
  return transformed(matrix, {
    x: ((1 + x) / 2) * box.width + x * distance,
    y: ((1 + y) / 2) * box.height + y * distance,
  });
}
