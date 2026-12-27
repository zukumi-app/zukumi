import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const serverChanges: Migration = {
  up: async (database) => {
    // Everybody sees the entry at the same moment, which can be later than saving it.
    await sql`alter table board_entry add column shown_at timestamptz`.execute(database);
  },
};
