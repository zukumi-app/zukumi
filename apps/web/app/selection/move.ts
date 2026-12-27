import {
  movedBy,
  newHolders,
  withContent,
  type BoardObject,
  type DocumentView,
  type Id,
  type Operation,
  type Point,
  type Rect,
} from '@zukumi/model';
import { tokens } from '@zukumi/design';

export const sides = ['right', 'below', 'left', 'above'] as const;
export type Side = (typeof sides)[number];

const { gap } = tokens.boardObjects.series;

/** Offset that brings the moved area next to the target. */
export function besideOffset(moved: Rect, target: Rect, side: Side): Point {
  const places: Readonly<Record<Side, Point>> = {
    right: { x: target.x + target.width + gap, y: target.y },
    left: { x: target.x - moved.width - gap, y: target.y },
    below: { x: target.x, y: target.y + target.height + gap },
    above: { x: target.x, y: target.y - moved.height - gap },
  };
  const { x, y } = places[side];
  return { x: x - moved.x, y: y - moved.y };
}

export function moveObjects(objects: readonly BoardObject[], by: Point): Operation[] {
  if (by.x === 0 && by.y === 0) return [];
  return objects
    .map((object) => ({ op: 'set' as const, object: object.id, props: movedBy(object, by) }))
    .filter(({ props }) => Object.keys(props).length > 0);
}

/** Moves objects with everything they hold, and settles which frame holds them afterwards. */
export function moveWithContent(
  objects: readonly BoardObject[],
  by: Point,
  view: DocumentView,
  height?: (id: Id) => number | undefined,
): Operation[] {
  if (by.x === 0 && by.y === 0) return [];
  const changes = new Map<Id, Record<string, unknown>>();
  const moved = new Map<Id, BoardObject>();
  for (const id of withContent(
    objects.map((object) => object.id),
    view,
  )) {
    const object = view.get(id);
    const props = object === undefined ? {} : movedBy(object, by);
    if (object === undefined || Object.keys(props).length === 0) continue;
    changes.set(id, props);
    // The properties come from an object of the same kind, which the compiler cannot follow.
    moved.set(id, { ...object, props: { ...object.props, ...props } } as BoardObject);
  }
  for (const [id, parent] of newHolders(moved, view, height)) {
    changes.set(id, { ...changes.get(id), parent });
  }
  return [...changes].map(([object, props]) => ({ op: 'set', object, props }));
}

/** Smallest area around all given ones. */
export function unionOf(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
    height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
  };
}
