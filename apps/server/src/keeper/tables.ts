import type { Id } from '@zukumi/model';
import type { ColumnType, Generated } from 'kysely';

/** `files`: only the pictures, of something that does not exist. */
export type OrderKind = 'account' | 'board' | 'objects' | 'files';

export interface KeeperTables {
  /** What the server wants to have deleted for good. */
  deletion_order: {
    id: Id;
    kind: OrderKind;
    target: Id;
    board_id: Id | null;
    objects: Id[] | null;
    ordered_by: Id | null;
    ordered_at: Date;
    finished_at: Date | null;
    attempts: Generated<number>;
    /** `null`: at once. Later after a failed attempt, or if the order was given in advance. */
    next_attempt_at: Date | null;
  };
  /** Numbers of deleted rows by rule, nothing else. */
  retention_run: {
    at: Date;
    counts: ColumnType<Record<string, number>, string, never>;
  };
}
