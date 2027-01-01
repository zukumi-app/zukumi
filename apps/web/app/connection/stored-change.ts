import {
  idSchema,
  pendingStepSchema,
  richTextSchema,
  seenIn,
  seenSchema,
  transactionSchema,
  withoutSeen,
  withSeen,
  type QueuedTransaction,
  type Seen,
} from '@zukumi/model';
import { z } from 'zod';

/**
 * A waiting change in the storage of the browser. A page of version 0.2.0 may be the next to read it,
 * and throws away what it does not know within the transaction. It overlooks what lies beside it.
 */
export interface StoredChange extends QueuedTransaction {
  /** One for each operation, in their order. Missing if there is nothing to say. */
  readonly seen?: readonly Seen[];
}

export const ownTextSchema = z.object({
  object: idSchema,
  field: z.string(),
  content: richTextSchema,
  basis: z.string().exactOptional(),
});

export const storedChangeSchema: z.ZodType<StoredChange> = z.object({
  transaction: transactionSchema,
  base: z.object({ epoch: idSchema, seq: z.int().min(0) }),
  createdAt: z.number(),
  texts: z.array(ownTextSchema),
  conditional: z.boolean(),
  own: z.record(z.string(), z.int()),
  step: pendingStepSchema.exactOptional(),
  seen: z.array(seenSchema).exactOptional(),
});

export function toStored(queued: QueuedTransaction): StoredChange {
  const { transaction } = queued;
  const seen = transaction.operations.map(seenIn);
  if (seen.every((each) => Object.keys(each).length === 0)) return queued;
  const operations = transaction.operations.map(withoutSeen);
  return { ...queued, transaction: { ...transaction, operations }, seen };
}

export function fromStored({ seen = [], ...queued }: StoredChange): QueuedTransaction {
  const { transaction } = queued;
  // An older page may have taken operations out meanwhile. Then nobody knows what belongs to which.
  if (seen.length !== transaction.operations.length) return queued;
  const operations = transaction.operations.map((operation, index) =>
    withSeen(operation, seen[index] ?? {}),
  );
  return { ...queued, transaction: { ...transaction, operations } };
}
