import type { Id, Seq } from '../base.ts';
import { kinds, type ObjectKind, type CreatableKind, type PropsByKind } from '../kinds/index.ts';
import { newObject } from '../object-changes.ts';
import type { BoardObject, BoardState } from '../objects.ts';
import type {
  CreateOperation,
  Entry,
  Operation,
  SentOperation,
  Transaction,
  WritableProps,
} from '../operations.ts';
import type { RichText } from '../rich-text.ts';
import type { SimulatedPerson } from '../testing.ts';
import { without } from '../typed-object.ts';
import { creationLike } from '../creation.ts';
import { exampleObject } from '../example-object.ts';

/** Valid ids that are easy to tell apart in a failure message. */
export function testId(number: number): Id {
  return `00000000-0000-4000-8000-${number.toString(16).padStart(12, '0')}`;
}

export function idSource(start = 1_000): () => Id {
  let next = start;
  return () => {
    next += 1;
    return testId(next);
  };
}

export const epoch = testId(0xe);
export const alice = testId(0xa);
export const bob = testId(0xb);

export function person(overrides: Partial<SimulatedPerson> = {}): SimulatedPerson {
  return { account: alice, name: 'Person A', color: 'ocean', right: 'edit', ...overrides };
}

export function noteProps(
  overrides: Partial<WritableProps<'note'>> = {},
): Required<WritableProps<'note'>> {
  const defaults = without(kinds.note.defaults(), 'author');
  return { x: 0, y: 0, order: 'V00000', ...defaults, ...overrides };
}

export function createNote(
  object: Id,
  overrides: Partial<WritableProps<'note'>> = {},
): CreateOperation {
  return { op: 'create', object, kind: 'note', props: noteProps(overrides) };
}

export function noteObject(
  id: Id,
  overrides: Partial<WritableProps<'note'>> = {},
  seqs: { createdSeq?: Seq; changedSeqs?: Record<string, Seq> } = {},
): BoardObject {
  const object = newObject(createNote(id, overrides), alice, seqs.createdSeq ?? 1);
  if (object === null) throw new Error('The test asks for an invalid note');
  return { ...object, changedSeqs: seqs.changedSeqs ?? {} };
}

/** As a browser sends it: nothing keeps it from naming properties that do not belong to the kind. */
export function createOperationOf(
  object: Id,
  kind: ObjectKind,
  props: object,
): Extract<SentOperation, { op: 'create' }> {
  return { op: 'create', object, kind, props: { ...props } };
}

/** A valid creation of an object with the usual properties of its kind. */
export function createKindOf<K extends CreatableKind>(
  id: Id,
  kind: K,
  props: Partial<PropsByKind[K]> = {},
): CreateOperation<K> {
  return creationLike(exampleObject(kind, id, props), id);
}

/** An object of any kind with its defaults, as if somebody had created it. */
export function objectOf<K extends ObjectKind>(
  kind: K,
  id: Id,
  overrides: Partial<WritableProps<K>> = {},
): BoardObject {
  const defaults = without(kinds[kind].defaults(), 'author', 'isVeiled');
  const props = { x: 0, y: 0, order: 'V00000', ...defaults, ...overrides };
  const object = newObject(createOperationOf(id, kind, props), alice, 1);
  if (object === null) throw new Error('The test asks for an invalid object');
  return object;
}

export function shapeObject(id: Id, overrides: Partial<WritableProps<'shape'>> = {}): BoardObject {
  return objectOf('shape', id, overrides);
}

export function boardState(objects: readonly BoardObject[] = [], seq = 10): BoardState {
  return { epoch, seq, objects: new Map(objects.map((object) => [object.id, object])) };
}

export function transaction(id: Id, ...operations: Operation[]): Transaction {
  return { id, operations };
}

export function entry(seq: Seq, id: Id, ...operations: Entry['operations']): Entry {
  return { seq, transaction: id, operations };
}

export function richText(...paragraphs: string[]): RichText {
  return {
    type: 'doc',
    content: paragraphs.map((text) =>
      text === ''
        ? { type: 'paragraph' }
        : { type: 'paragraph', content: [{ type: 'text', text }] },
    ),
  };
}
