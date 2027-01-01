import type { Id, Seq } from '../base.ts';
import { limits } from '../limits.ts';
import type { BoardObject } from '../objects.ts';
import type { SentOperation, SentTransaction } from '../operations.ts';
import type { ClientMessage } from '../protocol.ts';
import { valuesBefore, type ValuesBefore } from '../values-before.ts';
import { textsBefore } from '../writes.ts';
import { bytesOf, toSend, type QueuedTransaction } from './queue.ts';

/** A transaction without a result and how far it has come. */
export interface Waiting {
  queued: QueuedTransaction;
  isSent: boolean;
  /** The confirmed document already contains it, only the result is missing. */
  isApplied: boolean;
  /** The last change of each of its texts before it was applied. Missing if nobody has seen that. */
  textsBefore?: ReadonlyMap<string, Seq>;
  /** The values of the properties it sets before it was applied. Missing if nobody has seen that. */
  valuesBefore?: ValuesBefore;
  /** Grows in the order the changes were made. */
  readonly position: number;
}

/** Notes what everybody saw right before the change is applied. */
export function noteBefore(own: Waiting, get: (id: Id) => BoardObject | undefined): void {
  const { operations } = own.queued.transaction;
  const texts = textsBefore(operations, get);
  if (texts.size > 0) own.textsBefore = texts;
  own.valuesBefore = valuesBefore(operations, get);
}

const emptyMessage: ClientMessage = { type: 'transactions', transactions: [] };
export const bytesPerBatch = limits.messageBytes - bytesOf(emptyMessage);

/** Takes the next transactions to send and marks them as sent. Empty if nothing may be sent now. */
export function takeBatch(waiting: readonly Waiting[]): SentTransaction[] {
  const isAwaitingResults = waiting.some(({ isSent }) => isSent);
  const beingDeleted = new Set<Id>();
  const batch: SentTransaction[] = [];
  // Every transaction but the first one brings a comma along.
  let bytes = -1;
  for (const item of waiting) {
    const { operations } = item.queued.transaction;
    // Whether there is anything to bring back depends on who was faster with the deletion.
    if (restoresOneOf(operations, beingDeleted)) break;
    noteDeletions(operations, beingDeleted);
    if (item.isSent) continue;
    if (followsItsStep(item, waiting)) break;
    if (batch.length === limits.transactionsPerMessage) break;
    // Its conditions depend on the results of everything sent before.
    if (item.queued.conditional && isAwaitingResults) break;
    const transaction = toSend(item.queued);
    bytes += bytesOf(transaction) + 1;
    if (batch.length > 0 && bytes > bytesPerBatch) break;
    batch.push(transaction);
    item.isSent = true;
  }
  return batch;
}

function restoresOneOf(operations: readonly SentOperation[], objects: ReadonlySet<Id>): boolean {
  return operations.some(({ op, object }) => op === 'restore' && objects.has(object));
}

/**
 * What undo has to bring back is only known once the server has answered. Changes left by several
 * tabs can be out of order, and it must not wait for one that waits behind it.
 */
function followsItsStep(item: Waiting, waiting: readonly Waiting[]): boolean {
  const { transactions = [] } = item.queued.step ?? {};
  if (transactions.length === 0) return false;
  const first = waiting.findIndex((each) => transactions.includes(each.queued.transaction.id));
  return first !== -1 && first < waiting.indexOf(item);
}

function noteDeletions(operations: readonly SentOperation[], deleted: Set<Id>): void {
  for (const { op, object } of operations) if (op === 'delete') deleted.add(object);
}
