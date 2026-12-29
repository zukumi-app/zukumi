import type { ColumnType, Generated } from 'kysely';

export interface RecoveryTables {
  /** Waits here until the backup has written it to the list outside the database. */
  recovery_record: {
    id: Generated<number>;
    happened_at: Date;
    source: string;
    key: ColumnType<Readonly<Record<string, unknown>>, string>;
    /** `null`: the row is gone. */
    change: ColumnType<Readonly<Record<string, unknown>> | null, string | null>;
  };
}
