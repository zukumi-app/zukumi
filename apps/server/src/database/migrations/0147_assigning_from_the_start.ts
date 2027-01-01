import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** New boards allow assigning. Existing ones keep what is set. */
export const assigningFromTheStart: Migration = {
  up: async (database) => {
    await sql`alter table board alter column allows_assigning set default true`.execute(database);
  },
};
