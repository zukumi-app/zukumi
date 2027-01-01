import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Table, what identifies a row, and which values matter. */
const sources = [
  ['board_version', 'id', ''],
  ['comment', 'id', 'deleted_at,deleted_by'],
] as const;

/**
 * Also notes what the keeper removes after a period the administration can change. With a longer one
 * since, the period would not end again by itself after a recovery.
 */
export const endedPeriods: Migration = {
  up: async (database) => {
    for (const [table, key, columns] of sources) {
      await sql`
        create or replace trigger record_deletion after delete on ${sql.table(table)}
        for each row when (pg_trigger_depth() = 0)
        execute function record_recovery(${sql.lit(key)}, ${sql.lit(columns)})
      `.execute(database);
    }
  },
};
