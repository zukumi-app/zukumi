import type { Command } from '@zukumi/engine';
import { kinds, type BoardObject, type Rect } from '@zukumi/model';

/** What the engine changes, as it depends on the area around the object. */
export type AreaMeasure = 'width' | 'height' | 'x' | 'y' | 'rotation';
export type MeasureName = AreaMeasure | 'bend';

export interface Measure {
  readonly name: MeasureName;
  /** As people read and enter it, in whole units. */
  readonly value: number;
  readonly min?: number;
}

const sides = {
  free: ['width', 'height'],
  proportional: ['width', 'height'],
  width: ['width'],
  none: [],
} as const;

/** A straight connector has no middle that could lie elsewhere. */
/** Points a person has set lead the way instead. */
export function canBend(object: BoardObject): boolean {
  if (object.kind !== 'connector') return false;
  const { route, points } = object.props;
  return route !== 'straight' && points.length === 0;
}

/**
 * What can be entered as a number. The outer area is the one around a turned object. An anchored
 * one keeps its place.
 */
export function measuresOf(
  object: BoardObject,
  box: Rect,
  outer: Rect,
  isAnchored = false,
): Measure[] {
  if (object.kind === 'connector') {
    return canBend(object) ? [{ name: 'bend', value: Math.round(object.props.bend) }] : [];
  }
  const { resizes, turnsAround } = kinds[object.kind].abilities;
  // Another height gives a text larger or smaller letters.
  const own = object.kind === 'text' ? sides.free : sides[resizes];
  const rotation = 'rotation' in object.props ? object.props.rotation : 0;
  return [
    ...own.map((name) => ({ name, value: Math.round(box[name]), min: 1 })),
    ...(isAnchored ? [] : (['x', 'y'] as const)).map((name) => ({
      name,
      value: Math.round(outer[name]),
    })),
    ...(turnsAround === null ? [] : [{ name: 'rotation', value: Math.round(rotation) } as const]),
  ];
}

/** Every value alone is one step. The others stay exactly as they are, also between units. */
export function measureCommand(name: AreaMeasure, value: number, outer: Rect): Command {
  switch (name) {
    case 'width':
      return { type: 'resize', width: value };
    case 'height':
      return { type: 'resize', height: value };
    case 'x':
      return { type: 'move_to', x: value, y: outer.y };
    case 'y':
      return { type: 'move_to', x: outer.x, y: value };
    case 'rotation':
      return { type: 'turn_to', rotation: ((value % 360) + 360) % 360 };
  }
}
