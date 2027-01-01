import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** The server tells the watch when the periods were last checked. */
export const overdueDeletions: Migration = {
  up: async (database) => {
    await sql`grant select (at) on retention_run to zukumi_app`.execute(database);
  },
};
