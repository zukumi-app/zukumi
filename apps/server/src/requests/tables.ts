import type { Id } from '@zukumi/model';
import type { ColumnType, Generated } from 'kysely';

export interface RequestTables {
  access_request: {
    id: Id;
    account_id: Id;
    /** As the person has sent it. It may not exist. */
    asked_for: Id;
    /** Only one request for each day. */
    day: ColumnType<string, Date, never>;
    /** `null` if there is no such board, or no longer. */
    board_id: Id | null;
    asked_at: Date;
    answered_at: Generated<Date | null>;
  };
  invitation_count: {
    account_id: Id;
    /** The first invitation of the hour that counts. */
    counted_from: Date;
    invitations: number;
    /** Those that have found nobody, and those whose result is still open. */
    not_found: number;
  };
}
