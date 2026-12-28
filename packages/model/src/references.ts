import type { Id, Point } from './base.ts';
import type { DocumentView } from './client/index.ts';
import { connectorEnds, type Lookup, type MeasuredHeight } from './geometry/object-geometry.ts';
import type { ReferenceDefinition } from './kinds/definition.ts';
import { kindDefinition } from './kinds/index.ts';
import { propsOf, type BoardObject } from './objects.ts';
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
 * Properties to set so that no reference names a missing object, `null` if there is none. Connectors
 * end where they touched the object last.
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
  return Object.fromEntries(
    missing.map((reference) => {
      const { property } = reference;
      const isEnd = property === 'start' || property === 'end';
      const at = ends !== null && isEnd ? ends[property] : origin;
      return [property, reference.detached(referenceValue(object, reference), at)];
    }),
  );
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

/** Deletes objects after detaching everything that refers to them. */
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
  return [...detaching, ...[...ids].map((id): Operation => ({ op: 'delete', object: id }))];
}
