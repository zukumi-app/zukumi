import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Finds texts by their object and age, without reading them. */
export const withheldRetention: Migration = {
  up: async (database) => {
    await sql`
      grant select (board_id, object_id, field, removed_at), delete on withheld_text
      to zukumi_keeper
    `.execute(database);
  },
};
