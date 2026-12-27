import { type Base64, type Id } from '../base.ts';
import { convertObject } from '../convert.ts';
import { mayDelete, newObject, textOf, withProps, withText } from '../object-changes.ts';
import { type BoardObject } from '../objects.ts';
import { type Operation } from '../operations.ts';
import { type RichText } from '../rich-text.ts';
import { isTextOf, type OwnText, type QueuedTransaction } from './queue.ts';

/** Successive updates of one field with the own text after the last one. */
interface WaitingText {
  readonly op: 'text';
  readonly field: string;
  readonly generation: Id;
  readonly updates: Base64[];
  content: RichText;
}
type WaitingChange = Exclude<Operation, { op: 'text' }> | WaitingText;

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
  { object, field, generation, update }: Extract<Operation, { op: 'text' }>,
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
  for (const change of waiting) {
    if (change.op === 'delete') beforeDeletion = object ?? beforeDeletion;
    object = apply(object, beforeDeletion, change);
  }
  return object;
}

function apply(
  object: BoardObject | undefined,
  beforeDeletion: BoardObject | undefined,
  change: WaitingChange,
): BoardObject | undefined {
  switch (change.op) {
    case 'create':
      return object ?? newObject(change, null, 0) ?? undefined;
    case 'restore':
      return object ?? beforeDeletion;
    case 'delete':
      return object === undefined || mayDelete(object, change) ? undefined : object;
    case 'set':
      return object && withProps(object, change.props);
    case 'text':
      return object && withOwnText(object, change);
    case 'convert':
      return object && (convertObject(object, change.kind, null) ?? object);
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
