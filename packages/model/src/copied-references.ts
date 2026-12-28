import type { Id } from './base.ts';
import { kindDefinition } from './kinds/index.ts';
import { withProps } from './object-changes.ts';
import type { BoardObject } from './objects.ts';
import { referenceValue, detachedReferences } from './references.ts';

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
