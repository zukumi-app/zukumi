import { z } from 'zod';
import { recordSchema, seqSchema } from './base.ts';
import type { SentOperation } from './operations.ts';
import { without } from './typed-object.ts';

/** What the person saw when making an operation, for whoever refuses to read it as a part of it. */
export const seenSchema = z.object({
  ifUnchangedSince: seqSchema.exactOptional(),
  basis: recordSchema.exactOptional(),
  unlessDiscussed: z.literal(true).exactOptional(),
});
export type Seen = z.infer<typeof seenSchema>;

/** The operation as the released version 0.2.0 reads it. */
export function withoutSeen(operation: SentOperation): SentOperation {
  if (operation.op === 'restore') return { op: operation.op, object: operation.object };
  if (operation.op === 'delete') return without(operation, 'unlessDiscussed');
  if (operation.op !== 'set') return operation;
  const { op, object, props, ifUnchangedSince } = operation;
  return { op, object, props, ...(ifUnchangedSince !== undefined && { ifUnchangedSince }) };
}

/** What the operation loses without it. */
export function seenIn(operation: SentOperation): Seen {
  if (operation.op === 'restore' && operation.ifUnchangedSince !== undefined) {
    return { ifUnchangedSince: operation.ifUnchangedSince };
  }
  if (operation.op === 'set' && operation.basis !== undefined) return { basis: operation.basis };
  if (operation.op === 'delete' && operation.unlessDiscussed === true) {
    return { unlessDiscussed: true };
  }
  return {};
}

export function withSeen(
  operation: SentOperation,
  { ifUnchangedSince, basis, unlessDiscussed }: Seen,
): SentOperation {
  if (operation.op === 'restore' && ifUnchangedSince !== undefined) {
    return { ...operation, ifUnchangedSince };
  }
  if (operation.op === 'set' && basis !== undefined) return { ...operation, basis };
  if (operation.op === 'delete' && unlessDiscussed === true) {
    return { ...operation, unlessDiscussed };
  }
  return operation;
}
