import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Repeating an undone clearing must not take reactions given in between. */
export const restoredReactions: Migration = {
  up: async (database) => {
    await sql`alter table note_reaction add column restored_from uuid`.execute(database);
  },
};
