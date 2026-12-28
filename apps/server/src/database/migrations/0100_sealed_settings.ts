import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** The server encrypts them with a key that is in no table, so no copy of the database contains it. */
export const sealedSettings: Migration = {
  up: async (database) => {
    await sql`alter table preference add column sealed bytea`.execute(database);
    await sql`alter table guest add column sealed bytea`.execute(database);
  },
};
