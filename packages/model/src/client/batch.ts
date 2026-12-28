import type { Id } from '../base.ts';
import { limits } from '../limits.ts';
import type { SentOperation, SentTransaction } from '../operations.ts';
import type { ClientMessage } from '../protocol.ts';
import { bytesOf, toSend, type QueuedTransaction } from './queue.ts';

/** A transaction without a result and how far it has come. */
export interface Waiting {
  queued: QueuedTransaction;
  isSent: boolean;
  /** The confirmed document already contains it, only the result is missing. */
  isApplied: boolean;
  /** Grows in the order the changes were made. */
  readonly position: number;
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

function noteDeletions(operations: readonly SentOperation[], deleted: Set<Id>): void {
  for (const { op, object } of operations) if (op === 'delete') deleted.add(object);
}
