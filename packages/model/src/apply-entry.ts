import type { Id, Seq } from './base.ts';
import {
  textOf,
  withArrangedLayer,
  withChangedKind,
  withChangedProps,
  withChangedText,
} from './object-changes.ts';
import { ObjectDraft } from './object-map.ts';
import type { BoardObject, BoardState } from './objects.ts';
import type { Entry, EntryOperation } from './operations.ts';

/** Applies the next saved entry. Without Yjs, text updates collect in the tail of the field. */
export function applyEntry(state: BoardState, entry: Entry): BoardState {
  if (entry.seq !== state.seq + 1) throw new Error('The entry does not follow the state');
  const objects = new ObjectDraft(state.objects);
  applyEntryTo(objects, entry);
  return { epoch: state.epoch, seq: entry.seq, objects: objects.finish() };
}

interface EditableObjects {
  get: (id: Id) => BoardObject | undefined;
  set: (id: Id, object: BoardObject) => void;
  delete: (id: Id) => void;
}

/** Changes the given objects instead of making a new version. */
export function applyEntryTo(objects: EditableObjects, entry: Entry): void {
  for (const operation of entry.operations) {
    switch (operation.op) {
      case 'create':
        objects.set(operation.object.id, operation.object);
        break;
      case 'delete':
        objects.delete(operation.object);
        break;
      case 'set': {
        const object = existing(objects, operation.object);
        objects.set(object.id, withChangedProps(object, operation.props, entry.seq));
        break;
      }
      case 'text': {
        const object = existing(objects, operation.object);
        objects.set(object.id, withCollectedUpdate(object, operation, entry.seq));
        break;
      }
      case 'convert': {
        const object = existing(objects, operation.object);
        objects.set(object.id, withChangedKind(object, operation, entry.seq));
        break;
      }
      case 'replace':
        objects.set(operation.object.id, operation.object);
        break;
      case 'arrange': {
        const object = existing(objects, operation.object);
        objects.set(object.id, withArrangedLayer(object, operation.order, entry.seq));
        break;
      }
    }
  }
}

function withCollectedUpdate(
  object: BoardObject,
  { field, content, update }: Extract<EntryOperation, { op: 'text' }>,
  seq: Seq,
): BoardObject {
  const text = textOf(object, field);
  if (text === undefined) throw new Error('The entry names an unknown text field');
  const next = { ...text, content, tail: [...(text.tail ?? []), update] };
  return withChangedText(object, field, next, seq);
}

export function existing(objects: Pick<EditableObjects, 'get'>, id: Id): BoardObject {
  const object = objects.get(id);
  if (object === undefined) throw new Error('The entry names an object that does not exist');
  return object;
}
