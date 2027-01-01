import type { Id, Seq, Stand } from '../base.ts';
import { limits } from '../limits.ts';
import { withChangedLooksOnly } from '../merging-entries.ts';
import type { SentOperation, SentTransaction } from '../operations.ts';
import { plainText, type RichText } from '../rich-text.ts';
import { without } from '../typed-object.ts';
import type { PendingStep } from '../values-before.ts';
import {
  everyProperty,
  joinRun,
  joinText,
  kindProperty,
  lastOwnWrite,
  ownTextUntil,
  ownUntil,
  raise,
  textProperty,
  tidiedText,
  writeKey,
  type OwnWrites,
} from '../writes.ts';

/** Full own text of a field after a text operation, so that it survives a rejection. */
export interface OwnText {
  object: Id;
  field: string;
  content: RichText;
  /**
   * What the text is written in. A later text on the same basis contains this one, apart from what
   * the person has taken out. Missing if the whole text has been put in at once.
   */
  basis?: string;
}

/** A transaction the server has not confirmed yet, as kept in the storage of the browser. */
export interface QueuedTransaction {
  transaction: SentTransaction;
  /** What the person saw when making the change. */
  base: Stand;
  createdAt: number;
  texts: OwnText[];
  /** Applies only to properties nobody else has changed since the person saw them. */
  conditional: boolean;
  /**
   * Own writes confirmed since then, key `<object>/<property>`. Without them the predecessor of a
   * waiting change would overrule it.
   */
  own: Record<string, Seq>;
  /** What undo or redo has taken along, as far as that had no result yet. */
  step?: PendingStep;
}

/**
 * Whether the person has to decide about a waiting change. The server no longer recognises such an
 * old transaction, or the history of the board is a different one.
 */
export function needsDecision(queued: QueuedTransaction, epoch: Id, now: number): boolean {
  return queued.base.epoch !== epoch || now - queued.createdAt > limits.entryRetentionMs;
}

export function hasCondition(transaction: SentTransaction): boolean {
  return transaction.operations.some((operation) => 'ifUnchangedSince' in operation);
}

/** Objects that only lose what was left empty. */
export function tidiedBy({ operations }: SentTransaction): ReadonlySet<Id> {
  const tidying = operations.filter(
    (operation) =>
      tidiedText(operation) !== null ||
      (operation.op === 'delete' && operation.onlyIfBlank === true),
  );
  return new Set(tidying.map(({ object }) => object));
}

/** The transaction as it is sent, with conditions raised by the own writes. */
export function toSend(queued: QueuedTransaction): SentTransaction {
  const own = new Map(Object.entries(queued.own));
  const base = queued.conditional ? queued.base.seq : undefined;
  return {
    ...queued.transaction,
    operations: queued.transaction.operations.map((operation) => {
      if (operation.op === 'set') return conditionalSet(withChangedLooksOnly(operation), base, own);
      if (operation.op === 'delete') return conditionalDelete(operation, base, own);
      if (operation.op === 'convert') return conditionalConversion(operation, base, own);
      return operation;
    }),
  };
}

/** What a value takes in a message. Most letters outside of English need more than one byte. */
export function bytesOf(value: unknown): number {
  const text = JSON.stringify(value);
  let bytes = text.length;
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    // The two halves of a rare character count four bytes together.
    if (unit >= 0x80) bytes += unit < 0x800 || (unit >= 0xd800 && unit < 0xe000) ? 1 : 2;
  }
  return bytes;
}

/** Bytes of the transaction as JSON, with the longest conditions it can ever get. */
export function longestToSend(queued: QueuedTransaction): number {
  const operations = queued.transaction.operations.map(withoutCondition);
  const base = { ...queued.base, seq: Number.MAX_SAFE_INTEGER };
  const transaction = { ...queued.transaction, operations };
  return bytesOf(toSend({ ...queued, transaction, base, conditional: true }));
}

function withoutCondition(operation: SentOperation): SentOperation {
  switch (operation.op) {
    case 'set':
      return {
        op: operation.op,
        object: operation.object,
        props: operation.props,
        ...(operation.basis !== undefined && { basis: operation.basis }),
      };
    case 'delete':
      return without(operation, 'ifUnchangedSince');
    case 'convert':
      return { op: operation.op, object: operation.object, kind: operation.kind };
    case 'create':
    case 'restore':
    case 'text':
      return operation;
  }
}

function conditionalSet(
  operation: Extract<SentOperation, { op: 'set' }>,
  base: Seq | undefined,
  own: OwnWrites,
): SentOperation {
  const conditions = namesIn(operation).flatMap((property): [string, Seq][] => {
    const condition = operation.ifUnchangedSince?.[property] ?? base;
    if (condition === undefined) return [];
    if (isText(property)) {
      return [[property, ownTextUntil(own, operation.object, property, condition)]];
    }
    return [[property, Math.max(condition, lastOwnWrite(own, operation.object, property))]];
  });
  if (conditions.length === 0) return operation;
  return { ...operation, ifUnchangedSince: Object.fromEntries(conditions) };
}

const isText = (property: string): boolean => property.startsWith(textProperty(''));

/** What the operation sets, and the texts that would go with removed entries. */
function namesIn({
  props,
  ifUnchangedSince = {},
}: Extract<SentOperation, { op: 'set' }>): string[] {
  const texts = Object.keys(ifUnchangedSince).filter(isText);
  return [...Object.keys(props), ...texts];
}

/** One number covers the whole object. It rises as far as only own changes follow it. */
function conditionalDelete(
  operation: Extract<SentOperation, { op: 'delete' }>,
  base: Seq | undefined,
  own: OwnWrites,
): SentOperation {
  const condition = operation.ifUnchangedSince ?? base;
  if (condition === undefined) return operation;
  return {
    ...operation,
    ifUnchangedSince: ownUntil(own, operation.object, condition) ?? condition,
  };
}

function conditionalConversion(
  operation: Extract<SentOperation, { op: 'convert' }>,
  base: Seq | undefined,
  own: OwnWrites,
): SentOperation {
  const condition = operation.ifUnchangedSince ?? base;
  if (condition === undefined) return operation;
  const lastOwn = lastOwnWrite(own, operation.object, kindProperty);
  return { ...operation, ifUnchangedSince: Math.max(condition, lastOwn) };
}

/** The properties whose own writes raise the conditions of the operation. */
function conditionsOf(operation: SentOperation): string[] {
  if (operation.op === 'set') return [everyProperty, ...namesIn(operation)];
  return operation.op === 'convert' ? [everyProperty, kindProperty] : [];
}

/** Adds saved own writes to a later transaction as far as they concern it. */
export function withOwnWrites(queued: QueuedTransaction, saved: OwnWrites): QueuedTransaction {
  const added = new Map<string, Seq>();
  const own = {
    get: (key: string) => added.get(key) ?? queued.own[key],
    set: added.set.bind(added),
  };
  for (const operation of queued.transaction.operations) {
    if (operation.op === 'delete' || operation.op === 'set') {
      joinRun(own, operation.object, saved);
    }
    for (const property of conditionsOf(operation)) {
      if (isText(property)) joinText(own, operation.object, property, saved);
      const key = writeKey(operation.object, property);
      const seq = saved.get(key);
      if (seq !== undefined) raise(own, key, seq);
    }
  }
  if (added.size === 0) return queued;
  return { ...queued, own: { ...queued.own, ...Object.fromEntries(added) } };
}

export function isTextOf(text: OwnText, object: Id, field: string): boolean {
  return text.object === object && text.field === field;
}

/** Whether both change the same text of a field, or whether that is unknown. */
export function isSameText(
  one: QueuedTransaction,
  other: QueuedTransaction,
  { object, field }: Pick<OwnText, 'object' | 'field'>,
): boolean {
  const [first, second] = [one, other].map(({ transaction }) =>
    transaction.operations.find(
      (each) => each.op === 'text' && each.object === object && each.field === field,
    ),
  );
  if (first?.op !== 'text' || second?.op !== 'text') return true;
  return first.generation === second.generation;
}

/**
 * Prepares what several tabs have left for one queue. Tabs that wrote in the same text without
 * knowing of each other name the same basis, although neither text contains the other.
 */
export function joinParts(
  parts: readonly (readonly QueuedTransaction[])[],
): (readonly QueuedTransaction[])[] {
  const filled = parts.filter((part) => part.length > 0);
  if (filled.length < 2) return [...parts];
  return parts.map((part, index) =>
    part.map((queued) => ({
      ...queued,
      texts: queued.texts.map((text) =>
        text.basis === undefined ? text : { ...text, basis: `${text.basis} ${String(index)}` },
      ),
    })),
  );
}

/** Whether nothing is lost of an own text by keeping only the later one of the same field. */
export function isContainedIn(text: OwnText, later: OwnText): boolean {
  const isContinued = text.basis !== undefined && text.basis === later.basis;
  return isContinued || plainText(later.content).includes(plainText(text.content));
}
