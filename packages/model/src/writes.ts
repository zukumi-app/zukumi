import type { Id, Seq } from './base.ts';
import { isEntry, isObjectKind, ownPropertyNames, type ObjectKind } from './kinds/index.ts';
import { isCellLooks } from './kinds/table-looks.ts';
import type { BoardObject } from './objects.ts';
import type { AcceptedResult, Overruled, SentOperation } from './operations.ts';

/**
 * Number of the last own write per `<object>/<property>`. Creating an object counts for all its
 * properties and is kept under `<object>/*`. For each object it also knows the latest run of own
 * changes without one of someone else in between.
 */
export type OwnWrites = Pick<ReadonlyMap<string, Seq>, 'get'>;
export type WritableOwnWrites = Pick<Map<string, Seq>, 'get' | 'set'>;

/** Number of the change before the run, and of the last one in it. */
const beforeRun = 'run:before';
const endOfRun = 'run:end';

/** Stands for the last change of a text by somebody else that own writes have built on. */
const beneath = 'beneath:';

/** Stands for all properties of an object. */
export const everyProperty = '*';

/** Stands for bringing back a deleted object. It is no change of any property. */
export const restoration = 'restored';

/** Stands for deleting an object. It is no change of any property either. */
export const deletion = 'deleted';

/** Stands for a new layer key from the server. The order of the layers has not changed. */
export const arrangement = 'arranged';

/** Stands for the kind of an object. */
export const kindProperty = 'kind';

export function writeKey(object: Id, property: string = everyProperty): string {
  return `${object}/${property}`;
}

export function textProperty(field: string): string {
  return `text:${field}`;
}

/** Whether texts come and go with the entry. How cells look says nothing about whether they exist. */
export function holdsTexts(entry: string): boolean {
  return isEntry(entry) && !isCellLooks(entry);
}

/**
 * Those of the names that belong to texts within the entry, such as the cells of a row. None for a
 * property that is no entry.
 */
export function textsWithin(entry: string, names: Iterable<string>): string[] {
  if (!holdsTexts(entry)) return [];
  const id = entry.slice(entry.indexOf('/') + 1);
  return [...names].filter((name) => name.includes(id));
}

/** 0 without an own write. */
export function lastOwnWrite(writes: OwnWrites, object: Id, property: string): Seq {
  return Math.max(writes.get(writeKey(object, property)) ?? 0, writes.get(writeKey(object)) ?? 0);
}

/** Notes on which change of a text an own write builds. Has to come before the write itself. */
export function noteTextBefore(
  writes: WritableOwnWrites,
  object: Id,
  text: string,
  before: Seq = 0,
): void {
  if (before <= lastOwnWrite(writes, object, text)) return;
  raise(writes, writeKey(object, beneath + text), before);
}

/** Own writes elsewhere, for example in a later answer, with what they have built on. */
export function joinText(
  writes: WritableOwnWrites,
  object: Id,
  text: string,
  later: OwnWrites,
): void {
  noteTextBefore(writes, object, text, later.get(writeKey(object, beneath + text)) ?? 0);
}

/**
 * Up to which number a text has only own words after the given one. An own write does not count if it
 * has built on words of somebody else, because both are in the same text.
 */
export function ownTextUntil(writes: OwnWrites, object: Id, text: string, since: Seq): Seq {
  const others = writes.get(writeKey(object, beneath + text)) ?? 0;
  return others > since ? since : Math.max(since, lastOwnWrite(writes, object, text));
}

/** Number of the last change of a text, 0 if it comes into being with the first character. */
export function lastTextChange(object: BoardObject | undefined, field: string): Seq {
  if (object === undefined || !Object.hasOwn(object.texts, field)) return 0;
  return lastChange(object, textProperty(field));
}

/** The last change of each text the operations write in, by object and text. */
export function textsBefore(
  operations: readonly SentOperation[],
  get: (id: Id) => BoardObject | undefined,
): ReadonlyMap<string, Seq> {
  return new Map(
    operations.flatMap((operation): [string, Seq][] => {
      if (operation.op !== 'text') return [];
      const { object, field } = operation;
      return [[writeKey(object, textProperty(field)), lastTextChange(get(object), field)]];
    }),
  );
}

export function lastChange(object: BoardObject, property: string): Seq {
  return object.changedSeqs[property] ?? object.createdSeq;
}

/** Number of the last change of any property. Restoring the object is no change. */
export function lastChangeOf(object: BoardObject): Seq {
  let last = object.createdSeq;
  for (const [name, seq] of Object.entries(object.changedSeqs)) {
    if (seq > last && isPropertyOf(object, name)) last = seq;
  }
  return last;
}

/** Other numbers tell about restoring and arranging. */
function isPropertyOf({ props, texts }: BoardObject, name: string): boolean {
  if (name === kindProperty || Object.hasOwn(props, name)) return true;
  const start = textProperty('');
  return name.startsWith(start) && Object.hasOwn(texts, name.slice(start.length));
}

/** Notes an own change of an object. It continues the run if nobody else has come between. */
export function noteOwnChange(
  writes: WritableOwnWrites,
  object: Id,
  previous: Seq,
  seq: Seq,
): void {
  const end = writes.get(writeKey(object, endOfRun)) ?? 0;
  // A repeated transaction may be older than one that has been noted already.
  if (seq < end) return;
  if (end !== previous) writes.set(writeKey(object, beforeRun), previous);
  writes.set(writeKey(object, endOfRun), seq);
}

/** Adds the runs noted elsewhere, for example in a later answer. */
export function joinRun(writes: WritableOwnWrites, object: Id, later: OwnWrites): void {
  const end = later.get(writeKey(object, endOfRun));
  if (end === undefined) return;
  noteOwnChange(writes, object, later.get(writeKey(object, beforeRun)) ?? 0, end);
}

/**
 * Up to which number the object has only own changes after the given one. `null` if someone else has
 * worked on it in between, even if an own change came later.
 */
export function ownUntil(writes: OwnWrites, object: Id, since: Seq): Seq | null {
  const before = writes.get(writeKey(object, beforeRun)) ?? 0;
  const end = writes.get(writeKey(object, endOfRun)) ?? 0;
  if (end <= since) return since;
  return before <= since ? end : null;
}

export function hasOnlyOwnChanges(writes: OwnWrites, object: BoardObject, since: Seq): boolean {
  const until = ownUntil(writes, object.id, since);
  return until !== null && lastChangeOf(object) <= until;
}

/** Everything that carries its own number: the kind, properties and text fields. */
export function propertiesOf(object: BoardObject): string[] {
  return [
    kindProperty,
    ...Object.keys(object.props),
    ...Object.keys(object.texts).map(textProperty),
  ];
}

/**
 * Notes everything a saved transaction has written, without the overruled parts. If nobody knows what
 * its texts have built on, any earlier change of the object counts.
 */
export function addSavedWrites(
  writes: Map<string, Seq>,
  operations: readonly SentOperation[],
  { seq, overruled, previous }: AcceptedResult,
  known?: ReadonlyMap<string, Seq>,
): void {
  const basisOf = (key: string, object: Id): Seq | undefined => known?.get(key) ?? previous[object];
  const overruledByObject = Map.groupBy(overruled, ({ object }) => object);
  for (const operation of operations) {
    const parts = overruledByObject.get(operation.object) ?? [];
    if (isRefused(operation, parts)) continue;
    for (const property of writtenBy(operation)) {
      if (parts.some((part) => covers(part, property))) continue;
      const { object, op } = operation;
      const key = writeKey(object, property);
      if (op === 'text') noteTextBefore(writes, object, property, basisOf(key, object));
      raise(writes, key, seq);
    }
    if (operation.op === 'create') noteOwnChange(writes, operation.object, 0, seq);
  }
  for (const [object, before] of Object.entries(previous)) {
    noteOwnChange(writes, object, before, seq);
  }
}

/** Whether nothing of a new or converted object has been saved. */
function isRefused({ op }: SentOperation, parts: readonly Overruled[]): boolean {
  if (op === 'convert') return parts.some((part) => covers(part, kindProperty));
  return (
    op === 'create' && parts.some(({ props, field }) => props === undefined && field === undefined)
  );
}

/** A repeated transaction may report an older number than one before it. */
export function raise(writes: WritableOwnWrites, key: string, seq: Seq): void {
  writes.set(key, Math.max(writes.get(key) ?? 0, seq));
}

/** Properties an operation writes, `*` for all of them. */
export function writtenBy(operation: SentOperation): string[] {
  switch (operation.op) {
    case 'create':
      return [everyProperty];
    case 'restore':
      return [restoration];
    case 'set':
      return Object.keys(operation.props);
    case 'text':
      return [textProperty(operation.field)];
    case 'convert':
      return isObjectKind(operation.kind) ? writtenByConverting(operation.kind) : [];
    case 'delete':
      return [];
  }
}

/** The place may change too, but only to keep the centre. That does not count as a change. */
export function writtenByConverting(kind: ObjectKind): string[] {
  return [kindProperty, ...ownPropertyNames(kind)];
}

function covers({ props, field }: Overruled, property: string): boolean {
  if (field !== undefined) return property === textProperty(field);
  return props === undefined ? property === restoration : props.includes(property);
}

const isText = (property: string): boolean => property.startsWith(textProperty(''));

/**
 * The text whose empty place the operation clears away, `null` for any other. Undo and redo also
 * name when the place itself was changed, and they are a wish of the person.
 */
export function tidiedText(operation: SentOperation): string | null {
  if (operation.op !== 'set') return null;
  const conditions = Object.keys(operation.ifUnchangedSince ?? {});
  const text = conditions.find(isText);
  return text === undefined || !conditions.every(isText)
    ? null
    : text.slice(textProperty('').length);
}
