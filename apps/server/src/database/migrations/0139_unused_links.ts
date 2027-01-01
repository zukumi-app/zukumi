import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** A link that nobody has used ends early, and its period begins then. */
export const unusedLinks: Migration = {
  up: async (database) => {
    await sql`grant select (unused_until) on share_link to zukumi_keeper`.execute(database);
  },
};
