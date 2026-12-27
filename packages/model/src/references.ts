import { type Id, type Point } from './base.ts';
import { type DocumentView } from './client/index.ts';
import { connectorEnds, type Lookup, type MeasuredHeight } from './geometry/object-geometry.ts';
import { type ReferenceDefinition } from './kinds/definition.ts';
import { kindDefinition } from './kinds/index.ts';
import { withProps } from './object-changes.ts';
import { propsOf, type BoardObject } from './objects.ts';
import { type Operation } from './operations.ts';

/** Stands for the place of contact of references that have none. */
export const origin: Point = { x: 0, y: 0 };

export function referenceValue(object: BoardObject, { property }: ReferenceDefinition): unknown {
  return propsOf(object)[property];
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

/** Leads references to the copies of what they name. Those to anything else are detached. */
export function withCopiedReferences(
  object: BoardObject,
  copyOf: ReadonlyMap<Id, Id>,
): BoardObject {
  const redirected = kindDefinition(object.kind).references.flatMap(
    (reference): [string, unknown][] => {
      const value = referenceValue(object, reference);
      const copy = copyOf.get(reference.targetOf(value) ?? '');
      return copy === undefined ? [] : [[reference.property, reference.redirected(value, copy)]];
    },
  );
  const detached = detachedReferences(
    object,
    (id) => copyOf.has(id),
    () => undefined,
  );
  return withProps(object, { ...detached, ...Object.fromEntries(redirected) });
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
    const props = object && detachedReferences(object, (target) => !ids.has(target), get, height);
    return props ? [{ op: 'set', object: id, props }] : [];
  });
  return [...detaching, ...[...ids].map((id): Operation => ({ op: 'delete', object: id }))];
}
