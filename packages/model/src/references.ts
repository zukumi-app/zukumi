import type { Id, Point } from './base.ts';
import type { DocumentView } from './client/index.ts';
import {
  connectorEnds,
  pointsWithoutObjects,
  type Lookup,
  type MeasuredHeight,
} from './geometry/object-geometry.ts';
import type { ReferenceDefinition } from './kinds/definition.ts';
import { kindDefinition } from './kinds/index.ts';
import { propsOf, withSentProps, type BoardObject } from './objects.ts';
import type { Operation } from './operations.ts';

/** Stands for the place of contact of references that have none. */
export const origin: Point = { x: 0, y: 0 };

export function referenceValue(object: BoardObject, { property }: ReferenceDefinition): unknown {
  return propsOf(object)[property];
}

/** What the object names, by property. */
export function targetsOf(object: BoardObject): Map<string, Id | null> {
  return new Map(
    kindDefinition(object.kind).references.map((reference) => [
      reference.property,
      reference.targetOf(referenceValue(object, reference)),
    ]),
  );
}

/**
 * The same items, each object after what it refers to. Whatever comes alone lets go of everything that
 * is not there. Of objects that refer to each other, one has to be the first.
 */
export function targetsFirst<Item>(
  items: readonly Item[],
  objectOf: (item: Item) => BoardObject | undefined,
): Item[] {
  const all = items.map((item) => [item, objectOf(item)] as const);
  const waiting = new Map<Id, [Item, BoardObject]>();
  for (const [item, object] of all) {
    if (object !== undefined) waiting.set(object.id, [item, object]);
  }
  const ordered = new Set<Item>();
  const takeOne = (ids: Iterable<Id | null>): [Item, BoardObject][] => {
    const id = [...ids].find((each) => each !== null && waiting.has(each)) ?? '';
    const found = waiting.get(id);
    waiting.delete(id);
    return found === undefined ? [] : [found];
  };
  for (const [item, object] of all) {
    if (object === undefined) ordered.add(item);
    // A chain can be as long as the board is large, too long for a function that calls itself.
    const path = object === undefined ? [] : takeOne([object.id]);
    for (let last = path.at(-1); last !== undefined; last = path.at(-1)) {
      const next = takeOne(targetsOf(last[1]).values());
      if (next.length > 0) path.push(...next);
      else {
        ordered.add(last[0]);
        path.pop();
      }
    }
  }
  return [...ordered];
}

/**
 * Properties to set so that no reference names a missing object, `null` if there is none. Connectors
 * end where they touched the object last, and the points of their way stay where they are.
 */
export function detachedReferences(
  object: BoardObject,
  isThere: (target: Id) => boolean,
  lastKnown: Lookup,
  height?: MeasuredHeight,
): Record<string, unknown> | null {
  const missing = kindDefinition(object.kind).references.filter((reference) => {
    const target = reference.targetOf(referenceValue(object, reference));
    return target !== null && !isThere(target);
  });
  if (missing.length === 0) return null;
  const ends = object.kind === 'connector' ? connectorEnds(object, lastKnown, height) : null;
  const detached: Record<string, unknown> = Object.fromEntries(
    missing.map((reference) => {
      const { property } = reference;
      const isEnd = property === 'start' || property === 'end';
      const at = ends !== null && isEnd ? ends[property] : origin;
      return [property, reference.detached(referenceValue(object, reference), at)];
    }),
  );
  if (object.kind !== 'connector' || ends === null) return detached;
  const freed = {
    start: 'start' in detached ? ends.start : undefined,
    end: 'end' in detached ? ends.end : undefined,
  };
  return { ...detached, ...pointsWithoutObjects(object, freed, lastKnown, height) };
}

/**
 * What is still there of a board as it was. Whatever has lost something it named now names what it does
 * today, because its former place of contact would tell where something hidden lies. So would the
 * former points of a connector.
 */
export function remainingObjects(before: DocumentView, now: DocumentView): BoardObject[] {
  return [...before.ids()].flatMap((id) => {
    const [object, today] = [before.get(id), now.get(id)];
    if (object === undefined || today === undefined) return [];
    const targets = [...targetsOf(object).values()];
    if (targets.every((target) => target === null || now.get(target) !== undefined))
      return [object];
    const named = kindDefinition(object.kind).references.map(
      (reference) => [reference.property, referenceValue(today, reference)] as const,
    );
    const points = today.kind === 'connector' ? { points: today.props.points } : {};
    return [withSentProps(object, { ...Object.fromEntries(named), ...points })];
  });
}

/**
 * Leaves only those in the set that nothing outside of it still names. Asked is about references from
 * any object, and what stays holds on to everything it names itself.
 */
export function keepReferred(
  gone: Pick<Set<Id>, 'has' | 'delete' | 'size'>,
  objects: Pick<DocumentView, 'get' | 'ids'>,
  isHeld: (object: BoardObject, property: string, target: Id) => boolean,
): void {
  const links = [...objects.ids()].flatMap((id): [Id, Id][] => {
    const object = objects.get(id);
    if (object === undefined) return [];
    return [...targetsOf(object)].flatMap(([property, target]): [Id, Id][] =>
      target !== null && gone.has(target) && isHeld(object, property, target) ? [[id, target]] : [],
    );
  });
  for (let size = -1; size !== gone.size;) {
    size = gone.size;
    for (const [from, to] of links) if (!gone.has(from)) gone.delete(to);
  }
}

/**
 * Connectors that make no sense without the objects: whose end there has no chosen place, and those
 * that would not be at anything any more.
 */
export function linesWithout(ids: ReadonlySet<Id>, objects: DocumentView): Id[] {
  return [...objects.ids()].filter((id) => {
    const object = ids.has(id) ? undefined : objects.get(id);
    if (object?.kind !== 'connector') return false;
    const ends = [object.props.start, object.props.end];
    const lost = ends.filter((end) => end.object !== null && ids.has(end.object));
    const isLoose = ends.every((end) => end.object === null || lost.includes(end));
    return lost.length > 0 && (isLoose || lost.some(({ anchor }) => anchor === null));
  });
}

/**
 * Deletes objects after detaching everything that refers to them. What is deleted goes before what it
 * refers to, so that a large deletion in parts, and bringing it back in reverse, keeps the references.
 */
export function deleteOperations(
  ids: ReadonlySet<Id>,
  objects: DocumentView,
  height?: MeasuredHeight,
): Operation[] {
  const get: Lookup = (id) => objects.get(id);
  const detaching = [...objects.ids()].flatMap((id): Operation[] => {
    const object = ids.has(id) ? undefined : objects.get(id);
    if (object === undefined) return [];
    const props = detachedReferences(object, (target) => !ids.has(target), get, height);
    return props === null ? [] : [{ op: 'set', object: id, props }];
  });
  const deleting = targetsFirst([...ids].reverse(), get).reverse();
  return [...detaching, ...deleting.map((id): Operation => ({ op: 'delete', object: id }))];
}
