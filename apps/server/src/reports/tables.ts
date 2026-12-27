import type { Id } from '@zukumi/model';
import type { Generated } from 'kysely';

export interface ReportTables {
  /** Either about an object or about a comment, for each of them at most one that is open. */
  report: {
    id: Id;
    board_id: Id;
    object_id: Id | null;
    thread_id: Id | null;
    comment_id: Id | null;
    /** From when people who may moderate see it. Some minutes later than it was made. */
    shown_at: Date;
    /** Whether they have been told about it. */
    is_told: Generated<boolean>;
    resolved_at: Date | null;
  };
}
