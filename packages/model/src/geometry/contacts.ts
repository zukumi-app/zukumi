import type { Id, Point, Rect } from '../base.ts';
import type { ConnectorEnd } from '../kinds/connector.ts';
import { kindDefinition } from '../kinds/index.ts';
import { roomForName } from '../kinds/person-figure.ts';
import type { BoardObject } from '../objects.ts';
import { connectionPoints, sides, type Side } from './shape-paths.ts';
import { placeOf, type TurnedRect } from './transform.ts';

export type Lookup = (id: Id) => BoardObject | undefined;

/** Where a connector touches an object, or simply ends. */
export interface Contact extends Point {
  /** Side of the object as it lies on the board, `null` without an object. */
  readonly side: Side | null;
}

/** Every place where the end may touch its object. */
export function contactsOf(
  { object: id, anchor, x, y }: ConnectorEnd,
  get: Lookup,
  rectOf: (target: BoardObject) => Rect,
): Contact[] {
  const target = id === null ? undefined : get(id);
  if (target === undefined || target.kind === 'connector') return [{ x, y, side: null }];
  const rect = { ...rectOf(target), ...turnOf(target) };
  if (anchor !== null) return [belowName(contactAt(rect, anchor, nearestSide(anchor)), target)];
  const middles = middlesOf(target, rect);
  return sides.map((side) => belowName(contactAt(rect, middles[side], side), target));
}

/** At the lower side of a person a connector touches their name instead of running through it. */
function belowName(contact: Contact, { kind }: BoardObject): Contact {
  return contact.side === 'bottom' ? { ...contact, y: contact.y + roomForName(kind) } : contact;
}

function contactAt(rect: TurnedRect, share: Point, side: Side): Contact {
  const quarters = Math.round(rect.rotation / 90);
  const turned = sides[(sides.indexOf(side) + quarters) % sides.length] ?? side;
  return { ...placeOf(rect, share), side: turned };
}

/** Middle of each side on the outline, as shares of width and height. */
function middlesOf(target: BoardObject, { width, height }: Rect): Readonly<Record<Side, Point>> {
  // Anything else is a box. Measuring it would fail for one without any size, like an empty table.
  if (target.kind !== 'shape') return middlesOfBox;
  const points = connectionPoints(target.props.variant, width, height);
  const share = ({ x, y }: Point): Point => ({ x: x / width, y: y / height });
  return {
    top: share(points.top),
    right: share(points.right),
    bottom: share(points.bottom),
    left: share(points.left),
  };
}

const middlesOfBox: Readonly<Record<Side, Point>> = {
  top: { x: 0.5, y: 0 },
  right: { x: 1, y: 0.5 },
  bottom: { x: 0.5, y: 1 },
  left: { x: 0, y: 0.5 },
};

function nearestSide({ x, y }: Point): Side {
  const distances = { top: y, right: 1 - x, bottom: 1 - y, left: x };
  return sides.reduce((best, side) => (distances[side] < distances[best] ? side : best));
}

export function turnOf({ kind, props }: BoardObject): Pick<TurnedRect, 'rotation' | 'turnsAround'> {
  return {
    rotation: 'rotation' in props ? props.rotation : 0,
    turnsAround: kindDefinition(kind).abilities.turnsAround ?? 'center',
  };
}
