import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * Accounts that are there already may keep the language their browser had found for them. The default
 * changes right after, so that new accounts are never asked and no row has to be written.
 */
export const formerLanguage: Migration = {
  up: async (database) => {
    await sql`
      alter table account add column awaits_language boolean not null default true
    `.execute(database);
    await sql`alter table account alter column awaits_language set default false`.execute(database);
    await sql`grant update (awaits_language) on account to zukumi_app`.execute(database);
  },
};
