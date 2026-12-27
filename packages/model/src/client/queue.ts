import { type Id, type Seq, type Stand } from '../base.ts';
import { limits } from '../limits.ts';
import { type Operation, type Transaction } from '../operations.ts';
import { plainText, type RichText } from '../rich-text.ts';
import {
  everyProperty,
  joinRun,
  kindProperty,
  lastOwnWrite,
  ownUntil,
  raise,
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
  transaction: Transaction;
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
}

/**
 * Whether the person has to decide about a waiting change. The server no longer recognises such an
 * old transaction, or the history of the board is a different one.
 */
export function needsDecision(queued: QueuedTransaction, epoch: Id, now: number): boolean {
  return queued.base.epoch !== epoch || now - queued.createdAt > limits.entryRetentionMs;
}

export function hasCondition(transaction: Transaction): boolean {
  return transaction.operations.some((operation) => 'ifUnchangedSince' in operation);
}

/** The transaction as it is sent, with conditions raised by the own writes. */
export function toSend(queued: QueuedTransaction): Transaction {
  const own = new Map(Object.entries(queued.own));
  const base = queued.conditional ? queued.base.seq : undefined;
  return {
    ...queued.transaction,
    operations: queued.transaction.operations.map((operation) => {
      if (operation.op === 'set') return conditionalSet(operation, base, own);
      if (operation.op === 'delete') return conditionalDelete(operation, base, own);
      if (operation.op === 'convert') return conditionalConversion(operation, base, own);
      return operation;
    }),
  };
}

/** Length of the transaction as JSON, with the longest conditions it can ever get. */
export function longestToSend(queued: QueuedTransaction): number {
  const operations = queued.transaction.operations.map((operation) => {
    if (!('ifUnchangedSince' in operation)) return operation;
    const { ifUnchangedSince: _, ...unconditional } = operation;
    return unconditional;
  });
  const base = { ...queued.base, seq: Number.MAX_SAFE_INTEGER };
  const transaction = { ...queued.transaction, operations };
  return JSON.stringify(toSend({ ...queued, transaction, base, conditional: true })).length;
}

function conditionalSet(
  operation: Extract<Operation, { op: 'set' }>,
  base: Seq | undefined,
  own: OwnWrites,
): Operation {
  const conditions = Object.keys(operation.props).flatMap((property): [string, Seq][] => {
    const condition = operation.ifUnchangedSince?.[property] ?? base;
    if (condition === undefined) return [];
    return [[property, Math.max(condition, lastOwnWrite(own, operation.object, property))]];
  });
  if (conditions.length === 0) return operation;
  return { ...operation, ifUnchangedSince: Object.fromEntries(conditions) };
}

/** One number covers the whole object. It rises as far as only own changes follow it. */
function conditionalDelete(
  operation: Extract<Operation, { op: 'delete' }>,
  base: Seq | undefined,
  own: OwnWrites,
): Operation {
  const condition = operation.ifUnchangedSince ?? base;
  if (condition === undefined) return operation;
  return {
    ...operation,
    ifUnchangedSince: ownUntil(own, operation.object, condition) ?? condition,
  };
}

function conditionalConversion(
  operation: Extract<Operation, { op: 'convert' }>,
  base: Seq | undefined,
  own: OwnWrites,
): Operation {
  const condition = operation.ifUnchangedSince ?? base;
  if (condition === undefined) return operation;
  const lastOwn = lastOwnWrite(own, operation.object, kindProperty);
  return { ...operation, ifUnchangedSince: Math.max(condition, lastOwn) };
}

/** Adds saved own writes to a later transaction as far as they concern it. */
export function withOwnWrites(queued: QueuedTransaction, saved: OwnWrites): QueuedTransaction {
  const added = new Map<string, Seq>();
  const own = {
    get: (key: string) => added.get(key) ?? queued.own[key],
    set: added.set.bind(added),
  };
  for (const operation of queued.transaction.operations) {
    if (operation.op === 'delete') joinRun(own, operation.object, saved);
    if (operation.op !== 'set' && operation.op !== 'convert') continue;
    const properties = operation.op === 'set' ? Object.keys(operation.props) : [kindProperty];
    for (const property of [everyProperty, ...properties]) {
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
