import type { Base64, Id } from '../base.ts';
import { isObjectKind } from '../kinds/index.ts';
import { convertObject } from '../convert.ts';
import {
  acceptsField,
  mayDelete,
  newObject,
  textOf,
  withProps,
  withText,
} from '../object-changes.ts';
import { mergedProps } from '../merging-entries.ts';
import type { BoardObject } from '../objects.ts';
import type { SentOperation } from '../operations.ts';
import type { RichText, TextField } from '../rich-text.ts';
import { isTextOf, type OwnText, type QueuedTransaction } from './queue.ts';

/** Successive updates of one field with the own text after the last one. */
interface WaitingText {
  readonly op: 'text';
  readonly field: string;
  readonly generation: Id;
  readonly updates: Base64[];
  content: RichText;
}
type WaitingChange = Exclude<SentOperation, { op: 'text' }> | WaitingText;

/** Waiting changes of the given objects in the order they were made. */
export function waitingChanges(
  queue: Iterable<{
    readonly transaction: Pick<QueuedTransaction['transaction'], 'operations'>;
    readonly texts: readonly OwnText[];
  }>,
  objects: ReadonlySet<Id>,
): ReadonlyMap<Id, readonly WaitingChange[]> {
  const found = new Map<Id, WaitingChange[]>();
  for (const queued of queue) {
    for (const operation of queued.transaction.operations) {
      if (!objects.has(operation.object)) continue;
      const changes = found.get(operation.object) ?? [];
      found.set(operation.object, changes);
      if (operation.op === 'text') addText(changes, operation, queued);
      else changes.push(operation);
    }
  }
  return found;
}

function addText(
  changes: WaitingChange[],
  { object, field, generation, update }: Extract<SentOperation, { op: 'text' }>,
  { texts }: { readonly texts: readonly OwnText[] },
): void {
  const content = texts.find((text) => isTextOf(text, object, field))?.content;
  // Without an own text the field has been given up.
  if (content === undefined) return;
  const last = changes.at(-1);
  if (last?.op === 'text' && last.field === field && last.generation === generation) {
    last.updates.push(update);
    last.content = content;
  } else {
    changes.push({ op: 'text', field, generation, updates: [update], content });
  }
}

/**
 * What the person sees of one object: the confirmed version with the waiting changes on top. The
 * numbers stay those of the confirmed version.
 */
export function visibleObject(
  confirmed: BoardObject | undefined,
  lastDeleted: BoardObject | undefined,
  waiting: readonly WaitingChange[],
): BoardObject | undefined {
  let object = confirmed;
  let beforeDeletion = lastDeleted;
  const removed = new Map<string, TextField>();
  for (const change of waiting) {
    if (change.op === 'delete') beforeDeletion = object ?? beforeDeletion;
    const before = object;
    object = before === undefined ? broughtIn(beforeDeletion, change) : withChange(before, change);
    if (before === undefined || object === undefined || change.op !== 'set') continue;
    object = withReturnedTexts(before, object, removed);
  }
  return object;
}

/** Entries that come back get their texts again, as the server does it. */
function withReturnedTexts(
  before: BoardObject,
  object: BoardObject,
  removed: Map<string, TextField>,
): BoardObject {
  for (const [field, text] of Object.entries(before.texts)) {
    if (!Object.hasOwn(object.texts, field)) removed.set(field, text);
  }
  const returned = [...removed].filter(([field]) => acceptsField(object, field));
  if (returned.length === 0) return object;
  for (const [field] of returned) removed.delete(field);
  return { ...object, texts: { ...Object.fromEntries(returned), ...object.texts } };
}

/** What a change makes of an object that is not there. */
function broughtIn(
  beforeDeletion: BoardObject | undefined,
  change: WaitingChange,
): BoardObject | undefined {
  switch (change.op) {
    case 'create':
      return newObject(change, null, 0) ?? undefined;
    case 'restore':
      return beforeDeletion;
    case 'delete':
    case 'set':
    case 'text':
    case 'convert':
      return undefined;
  }
}

function withChange(object: BoardObject, change: WaitingChange): BoardObject | undefined {
  switch (change.op) {
    case 'create':
    case 'restore':
      return object;
    case 'delete':
      return mayDelete(object, change) ? undefined : object;
    case 'set':
      return withProps(object, mergedProps(object, change));
    case 'text':
      return withOwnText(object, change);
    case 'convert':
      if (!isObjectKind(change.kind)) return object;
      return convertObject(object, change.kind, null) ?? object;
  }
}

function withOwnText(
  object: BoardObject,
  { field, generation, updates, content }: WaitingText,
): BoardObject {
  const text = textOf(object, field);
  if (text?.generation !== generation) return object;
  return withText(object, field, { ...text, content, tail: [...(text.tail ?? []), ...updates] });
}
