import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Orders to delete the files of a copy that was never finished. */
export const leftFiles: Migration = {
  up: async (database) => {
    await sql`
      alter table deletion_order
        drop constraint deletion_order_kind_check,
        add constraint deletion_order_kind_check
          check (kind in ('account', 'board', 'objects', 'files'))
    `.execute(database);
    // The server gives such an order in advance and says from when on it counts.
    await sql`
      grant insert (next_attempt_at) on deletion_order to zukumi_app
    `.execute(database);
  },
};
