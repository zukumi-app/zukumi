import type { SentOperation } from '../operations.ts';
import { isSameValue } from '../values.ts';
import { correctWaiting, withResult } from '../values-before.ts';
import type { Waiting } from './batch.ts';
import type { QueuedTransaction } from './queue.ts';

interface Correction {
  readonly item: Waiting;
  /** The same as before if it does not belong to the settled change. */
  readonly queued: QueuedTransaction;
  /** Missing if they stay as they are. */
  readonly operations?: SentOperation[];
}

/**
 * What a result means for undo and redo that still wait. The person can have asked for them before it
 * was known what the change had replaced.
 */
export function correctionsAfter(
  { queued: { transaction }, valuesBefore: before = new Map() }: Waiting,
  later: readonly Waiting[],
  isSaved: boolean,
): Correction[] {
  const changed = new Set<string>();
  return later.map((item) => {
    const { queued } = item;
    const { step, transaction: waiting } = queued;
    const settled = { transaction, isSaved, before, changed };
    const operations = correctWaiting(waiting.operations, step, settled);
    const belongs = step?.transactions.includes(transaction.id) === true;
    return {
      item,
      queued: belongs ? { ...queued, step: withResult(step, transaction, isSaved) } : queued,
      ...(!isSameValue(operations, waiting.operations) && { operations }),
    };
  });
}
