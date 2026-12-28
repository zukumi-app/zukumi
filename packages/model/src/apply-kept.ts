import { isUnchanged } from './apply-checks.ts';
import type { Id, Seq } from './base.ts';
import type { Draft } from './draft.ts';
import type { SentOperation, SentTransaction } from './operations.ts';
import { keepReferred } from './references.ts';
import { hasOnlyOwnChanges, writeKey } from './writes.ts';

/**
 * What a conditional deletion leaves, because somebody else has worked on it or attached something to
 * it since.
 */
export function keptObjects(
  { objects, own }: Draft,
  { operations }: SentTransaction,
): ReadonlySet<Id> {
  const deletions = operations.filter((operation) => operation.op === 'delete');
  const conditions = new Map(
    deletions.flatMap(({ object, ifUnchangedSince: since }): [Id, Seq][] =>
      since === undefined ? [] : [[object, since]],
    ),
  );
  if (conditions.size === 0) return new Set();
  const gone = new Set(deletions.map(({ object }) => object));
  for (const [id, since] of conditions) {
    const object = objects.get(id);
    if (object !== undefined && !hasOnlyOwnChanges(own, object, since)) gone.delete(id);
  }
  const sets = conditionsOfSets(operations);
  const all = {
    get: (id: Id) => objects.get(id),
    ids: () => [...objects.values()].map(({ id }) => id),
  };
  keepReferred(gone, all, (object, property, target) => {
    const key = writeKey(object.id, property);
    if (sets.has(key) && isUnchanged(own, object, property, sets.get(key))) return false;
    return conditions.has(object.id) || !isUnchanged(own, object, property, conditions.get(target));
  });
  return new Set([...conditions.keys()].filter((id) => !gone.has(id)));
}

/** The conditions of all properties the operations set. */
function conditionsOfSets(
  operations: readonly SentOperation[],
): ReadonlyMap<string, Seq | undefined> {
  return new Map(
    operations.flatMap((operation) =>
      operation.op === 'set'
        ? Object.keys(operation.props).map((name): [string, Seq | undefined] => [
            writeKey(operation.object, name),
            operation.ifUnchangedSince?.[name],
          ])
        : [],
    ),
  );
}
