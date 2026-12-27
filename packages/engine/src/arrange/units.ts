import type { Id, Point, Rect } from '@zukumi/model';
import { union } from '../geometry.ts';
import type { Placed } from '../scene/reading-order.ts';

/** An object as arranging sees it. The rectangle is upright, also around a turned object. */
export interface Member extends Placed {
  readonly parent: Id | null;
  /** From the outermost to the innermost. */
  readonly groups: readonly Id[];
}

/** What moves as one: an object, a group, or a frame. The content of a frame follows it. */
export interface Unit extends Placed {
  readonly ids: readonly Id[];
}

export interface Move {
  readonly ids: readonly Id[];
  readonly by: Point;
}

/** Shorter moves only come from rounding. */
const SHORTEST_MOVE = 0.001;

/** `opened` counts the nested groups in which the person selects single objects. */
export function unitsOf(selected: readonly Member[], opened = 0): Unit[] {
  const ids = new Set(selected.map(({ id }) => id));
  const units = new Map<Id, Member[]>();
  for (const member of selected) {
    if (member.parent !== null && ids.has(member.parent)) continue;
    const id = member.groups[opened] ?? member.id;
    units.set(id, [...(units.get(id) ?? []), member]);
  }
  return [...units].map(([id, members]) => ({
    id,
    ids: members.map((member) => member.id),
    rect: boundsOf(members),
  }));
}

export function boundsOf(placed: readonly Placed[]): Rect {
  const bounds = union(placed.map(({ rect }) => rect));
  if (bounds === null) throw new Error('Nothing has no bounds');
  return bounds;
}

/** Moves of units to new places. Those that stay are left out. */
export function movesTo(places: Iterable<readonly [Unit, Partial<Point>]>): Move[] {
  return [...places]
    .map(([{ ids, rect }, { x = rect.x, y = rect.y }]) => ({
      ids,
      by: { x: x - rect.x, y: y - rect.y },
    }))
    .filter(({ by }) => Math.abs(by.x) >= SHORTEST_MOVE || Math.abs(by.y) >= SHORTEST_MOVE);
}
