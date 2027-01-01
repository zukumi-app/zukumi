import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * Tells which tabs have written a hidden note and what their latest versions were, so that no text
 * replaces another one its writer has not seen. Empty for notes from before.
 */
export const noteWriters: Migration = {
  up: async (database) => {
    await sql`alter table hidden_note add column writers jsonb not null default '[]'`.execute(
      database,
    );
  },
};
