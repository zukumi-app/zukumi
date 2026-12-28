import type { Id } from '../base.ts';
import type { BoardObject } from '../objects.ts';
import type { RejectReason } from '../operations.ts';

/**
 * What a transaction does to one object, all of its operations together. That includes what follows
 * for objects nobody named: detached references, content set free and new layer keys.
 */
export interface ObjectEffect {
  readonly object: Id;
  /** Before the transaction, undefined for a new or restored object. */
  readonly before: BoardObject | undefined;
  /** After the transaction, undefined for a deleted object. */
  readonly after: BoardObject | undefined;
  /** The server only had to make room for another layer. The order of the layers stays the same. */
  readonly isOnlyArranged: boolean;
  /** Any object of the board as it is after the transaction. */
  readonly get: (id: Id) => BoardObject | undefined;
}

/** A condition besides the right of the person. A reason rejects the whole transaction. */
export type TransactionRule = (effect: ObjectEffect) => RejectReason | null;
