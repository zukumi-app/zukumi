import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const boardCreation: Migration = {
  up: async (database) => {
    // Only the day, because the board also knows who has created it.
    await sql`alter table board add column created_on date`.execute(database);
    await sql`
      update board set created_on = (creation_key_at at time zone 'UTC')::date
    `.execute(database);
    await sql`
      alter table board alter column created_on set default (now() at time zone 'UTC')::date
    `.execute(database);
  },
};
