import { type Id, type Rect } from './base.ts';
import { type DocumentView } from './client/index.ts';
import { outerRect, type Lookup, type MeasuredHeight } from './geometry/object-geometry.ts';
import { kinds, type ObjectKind } from './kinds/index.ts';
import { compareLayer, type BoardObject } from './objects.ts';
import { compareInStack } from './stacks.ts';
import { isVeiled } from './veil.ts';

/** Bottom to top. The content of a holder follows directly after the holder. */
export function layerOrder(objects: Iterable<BoardObject>): BoardObject[] {
  const sorted = [...objects].sort(compareLayer);
  const known = new Set(sorted.map(({ id }) => id));
  const content = Map.groupBy(sorted, ({ props: { parent } }) =>
    parent !== null && known.has(parent) ? parent : null,
  );
  for (const { id, kind } of sorted) {
    const notes = kind === 'stack' ? content.get(id) : undefined;
    if (notes !== undefined) content.set(id, notes.toSorted(fromBottomOfStack));
  }
  const placed = new Set<BoardObject>();
  const waiting = [...(content.get(null) ?? [])].reverse();
  const place = (): void => {
    for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
      if (placed.has(next)) continue;
      placed.add(next);
      waiting.push(...(content.get(next.id) ?? []).toReversed());
    }
  };
  place();
  // Until the server has answered, objects can hold each other in a circle.
  for (const object of sorted) {
    if (placed.has(object)) continue;
    waiting.push(object);
    place();
  }
  return [...placed];
}

/** A stack has an order of its own. */
function fromBottomOfStack(a: BoardObject, b: BoardObject): number {
  return a.kind === 'note' && b.kind === 'note' ? compareInStack(b, a) : 0;
}

/** The ids, everything they hold, and the topics that belong to one of them. */
export function withContent(ids: Iterable<Id>, objects: DocumentView): Set<Id> {
  const found = new Set(ids);
  if (![...found].some((id) => canHold(objects.get(id)))) return found;
  const content = Map.groupBy(all(objects), holderOf);
  // A set also visits what is added on the way.
  for (const id of found) for (const { id: held } of content.get(id) ?? []) found.add(held);
  return found;
}

/**
 * All objects that cannot be moved or deleted without something the person may not change. Nobody may
 * change a frame with hidden contents.
 */
export function holdersOfUnchangeable(objects: DocumentView, mayProtect: boolean): Set<Id> {
  const found = new Set<Id>();
  for (const object of all(objects)) {
    if (!isUnchangeable(object, mayProtect)) continue;
    let holder = objects.get(holderOf(object) ?? '');
    while (canHold(holder) && holder !== undefined && !found.has(holder.id)) {
      found.add(holder.id);
      holder = objects.get(holderOf(holder) ?? '');
    }
  }
  return found;
}

function isUnchangeable(object: BoardObject, mayProtect: boolean): boolean {
  return isVeiled(object) || (object.props.protected && !mayProtect);
}

/** What the object goes along with. */
function holderOf({ props }: BoardObject): Id | null {
  return 'branch' in props && props.branch !== null ? props.branch : props.parent;
}

/** Innermost frame that contains the rectangle completely, never one of `moved` or within them. */
export function holderAt(
  rect: Rect,
  moved: ReadonlySet<Id>,
  objects: DocumentView,
  height?: MeasuredHeight,
): Id | null {
  return holderFinder(objects, height)(rect, moved);
}

/** The same for many rectangles on one board, which is only searched for frames once. */
export function holderFinder(
  objects: DocumentView,
  height?: MeasuredHeight,
): (rect: Rect, moved: ReadonlySet<Id>) => Id | null {
  const get = objects.get.bind(objects);
  const holders = holdersOf(all(objects), get, height);
  return (rect, moved) => innermost(rect, moved, holders, get);
}

/**
 * Holders after a gesture, for every object that gets a different one. `changed` contains the new,
 * moved and resized objects as they are afterwards.
 */
export function newHolders(
  changed: ReadonlyMap<Id, BoardObject>,
  objects: DocumentView,
  height?: MeasuredHeight,
): Map<Id, Id | null> {
  const found = new Map<Id, Id | null>();
  const get: Lookup = (id) => {
    const object = changed.get(id) ?? objects.get(id);
    const parent = found.get(id);
    if (object === undefined || parent === undefined) return object;
    return { ...object, props: { ...object.props, parent } } as BoardObject;
  };
  const later = [...changed.values()].filter(({ id }) => objects.get(id) === undefined);
  const present = [...all(objects)].map((object) => changed.get(object.id) ?? object).concat(later);
  const holders = holdersOf(present, get, height);
  const changedHolders = holders.filter(({ id }) => changed.has(id));

  for (const object of present) {
    const { id, props } = object;
    if (hasPlaceFromOthers(object, get) || isVeiled(object)) continue;
    const rect = outerRect(object, get, height);
    const isConcerned =
      changed.has(id) ||
      (props.parent !== null && changed.has(props.parent)) ||
      isConnectedTo(object, changed) ||
      changedHolders.some((holder) => contains(holder.rect, rect));
    if (!isConcerned) continue;
    const holder = innermost(rect, new Set([id]), holders, get);
    if (holder !== props.parent) found.set(id, holder);
  }
  return found;
}

interface Holder {
  readonly id: Id;
  readonly rect: Rect;
}

function holdersOf(
  objects: Iterable<BoardObject>,
  get: Lookup,
  height: MeasuredHeight | undefined,
): Holder[] {
  return [...objects]
    .filter((object) => isHolder(object) && !isVeiled(object))
    .map((object) => ({ id: object.id, rect: outerRect(object, get, height) }));
}

function innermost(
  rect: Rect,
  excluded: ReadonlySet<Id>,
  holders: readonly Holder[],
  get: Lookup,
): Id | null {
  const containing = holders.filter(
    (holder) => contains(holder.rect, rect) && !isWithin(holder.id, excluded, get),
  );
  const [first, ...others] = containing;
  if (first === undefined) return null;
  return others.reduce((best, holder) => (isFurtherIn(holder, best, get) ? holder : best), first)
    .id;
}

function isFurtherIn(holder: Holder, than: Holder, get: Lookup): boolean {
  const [area, otherArea] = [areaOf(holder.rect), areaOf(than.rect)];
  if (area !== otherArea) return area < otherArea;
  if (isWithin(holder.id, new Set([than.id]), get)) return true;
  if (isWithin(than.id, new Set([holder.id]), get)) return false;
  const [object, other] = [get(holder.id), get(than.id)];
  return object !== undefined && other !== undefined && compareLayer(object, other) > 0;
}

/** Whether the object is one of the others or held by one, over any number of holders. */
function isWithin(id: Id, others: ReadonlySet<Id>, get: Lookup): boolean {
  const seen = new Set<Id>();
  for (let next: Id | null = id; next !== null && !seen.has(next);) {
    if (others.has(next)) return true;
    seen.add(next);
    next = get(next)?.props.parent ?? null;
  }
  return false;
}

/** Whether objects of the kind can hold any other object. */
function isHolder(object: { readonly kind: ObjectKind }): boolean {
  return kinds[object.kind].abilities.holds === 'any';
}

function canHold(object: { readonly kind: ObjectKind } | undefined): boolean {
  if (object === undefined) return false;
  return object.kind === 'mindmap_node' || kinds[object.kind].abilities.holds.length > 0;
}

/** Cards on a kanban board and topics of a mind map do not lie where their own place says. */
export function hasPlaceFromOthers({ props, kind }: BoardObject, get: Lookup): boolean {
  if (kind === 'mindmap_node') return props.branch !== null;
  const holder = props.parent === null ? undefined : get(props.parent);
  return holder !== undefined && !isHolder(holder);
}

function isConnectedTo(object: BoardObject, others: ReadonlyMap<Id, BoardObject>): boolean {
  if (object.kind !== 'connector') return false;
  const { start, end } = object.props;
  return [start.object, end.object].some((id) => id !== null && others.has(id));
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function areaOf({ width, height }: Rect): number {
  return width * height;
}

function* all(objects: DocumentView): Generator<BoardObject> {
  for (const id of objects.ids()) {
    const object = objects.get(id);
    if (object !== undefined) yield object;
  }
}
