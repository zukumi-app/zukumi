import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

const grants = {
  account: 'select',
  session: 'select, insert, delete',
  preference: 'select, insert, update',
  board: 'select, insert, update',
  board_access: 'select, insert, update, delete',
  board_visit: 'select, insert, update',
  board_entry: 'select, insert',
  board_snapshot: 'select, insert, update',
  deleted_object: 'select, insert, delete',
  kysely_migration: 'select',
} as const;

export const applicationRole: Migration = {
  up: async (database) => {
    // Roles belong to all databases of a server, so another one may have created it.
    await sql`
      do $$ begin
        create role zukumi_app login;
      exception when duplicate_object or unique_violation then
        null;
      end $$
    `.execute(database);
    for (const [table, rights] of Object.entries(grants)) {
      await sql`grant ${sql.raw(rights)} on ${sql.table(table)} to zukumi_app`.execute(database);
    }
  },
};
