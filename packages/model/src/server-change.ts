import type { Id } from './base.ts';
import { withChangedProps } from './object-changes.ts';
import type { ObjectKind } from './kinds/index.ts';
import { detachedReferences } from './references.ts';
import { ObjectDraft } from './object-map.ts';
import { boardObjectSchema, type BoardObject, type BoardState, type ObjectOf } from './objects.ts';
import { objectIdOf, type Entry, type EntryOperation } from './operations.ts';
import { lastChangeOf } from './writes.ts';

/** An object without the numbers it gets when it is saved. */
export type NewObject = {
  [K in ObjectKind]: Omit<ObjectOf<K>, 'createdSeq' | 'changedSeqs'>;
}[ObjectKind];

/** What the server itself changes. Neither rights nor limits hold it up. */
export type ServerOperation =
  /** Takes the place of an object with the same id. */
  | { op: 'put'; object: NewObject }
  | { op: 'set'; object: Id; props: Record<string, unknown> }
  | { op: 'delete'; object: Id };

export interface ServerChange {
  readonly state: BoardState;
  readonly entry: Entry;
  /** Last version of the objects the change has deleted. */
  readonly deleted: readonly BoardObject[];
}

/**
 * Applies a change of the server as an ordinary entry. A missing object and one that does not fit its
 * schema are mistakes of the caller.
 */
export function applyServerChange(
  state: BoardState,
  operations: readonly ServerOperation[],
  { transaction, shownAt }: Pick<Entry, 'transaction' | 'shownAt'>,
): ServerChange {
  const seq = state.seq + 1;
  const objects = new ObjectDraft(state.objects);
  const deleted: BoardObject[] = [];

  const existing = (id: Id): BoardObject => {
    const object = objects.get(id);
    if (object === undefined) throw new Error('The change names an object that does not exist');
    return object;
  };
  const apply = (operation: ServerOperation): EntryOperation => {
    switch (operation.op) {
      case 'put': {
        const object = { ...operation.object, createdSeq: seq, changedSeqs: {} };
        objects.set(object.id, object);
        return { op: 'create', object };
      }
      case 'set': {
        const { object: id, props } = operation;
        const before = existing(id);
        objects.set(id, withChangedProps(before, props, seq));
        return { op: 'set', object: id, props, previous: lastChangeOf(before) };
      }
      case 'delete':
        deleted.push(existing(operation.object));
        objects.delete(operation.object);
        return { op: 'delete', object: operation.object };
    }
  };

  const applied = operations.map(apply);
  const detaching = deleted.length === 0 ? [] : detachingFrom(state, objects, deleted).map(apply);
  const all = [...applied, ...detaching];
  refuseUnreadable(objects, all);
  const entry: Entry = {
    seq,
    transaction,
    operations: all,
    ...(shownAt !== undefined && { shownAt }),
  };
  return { state: { epoch: state.epoch, seq, objects: objects.finish() }, entry, deleted };
}

/** A single object that nobody can read would keep everybody from opening the board. */
function refuseUnreadable(objects: ObjectDraft, operations: readonly EntryOperation[]): void {
  for (const id of new Set(operations.map(objectIdOf))) {
    const object = objects.get(id);
    if (object === undefined) continue;
    const { error } = boardObjectSchema.safeParse(object);
    if (error !== undefined) {
      throw new Error(`The change leaves an invalid object: ${object.kind}`, { cause: error });
    }
  }
}

/** Nothing may refer to an object that is gone. Connectors end where they touched it last. */
function detachingFrom(
  before: BoardState,
  objects: ObjectDraft,
  deleted: readonly BoardObject[],
): ServerOperation[] {
  const gone = new Map(deleted.map((object) => [object.id, object]));
  const lastKnown = (id: Id): BoardObject | undefined => objects.get(id) ?? gone.get(id);
  return [...before.objects.keys()].flatMap((id): ServerOperation[] => {
    const object = objects.get(id);
    if (object === undefined) return [];
    const props = detachedReferences(object, (target) => objects.has(target), lastKnown);
    return props === null ? [] : [{ op: 'set', object: id, props }];
  });
}
