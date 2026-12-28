import type { Selectable } from 'kysely';
import type { DatabaseTransaction } from '../database/database.ts';
import type { KeeperTables } from './tables.ts';

export type DeletionOrder = Selectable<KeeperTables['deletion_order']>;

/** Deletes what the order names, or throws if the order is not justified. */
export type OrderHandler = (
  transaction: DatabaseTransaction,
  order: DeletionOrder,
) => Promise<void>;

export type RefusalReason =
  | 'unknown_kind'
  | 'incomplete'
  | 'last_owner'
  | 'last_team_owner'
  | 'not_in_trash'
  | 'not_deleted'
  | 'still_on_board'
  | 'snapshot_too_old';

/** The order does not match what the database says. It stays open and is checked again later. */
export class OrderRefused extends Error {
  override readonly name = 'OrderRefused';

  readonly code: RefusalReason;

  constructor(code: RefusalReason) {
    super(`The order was refused: ${code}`);
    this.code = code;
  }
}
