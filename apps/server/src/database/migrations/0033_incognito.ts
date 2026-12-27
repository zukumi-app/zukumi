import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** The mode outlasts the round, until somebody turns it off. */
export const incognito: Migration = {
  up: async (database) => {
    await sql`
      alter table round
        add column pointers_at jsonb not null default '{"x":0,"y":0}',
        add column turned_off_at timestamptz
    `.execute(database);
    await sql`alter table round alter column pointers_at drop default`.execute(database);
  },
};
