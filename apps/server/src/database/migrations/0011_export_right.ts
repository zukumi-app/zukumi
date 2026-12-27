import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const exportRight: Migration = {
  up: async (database) => {
    await sql`
      alter table board
      add column export_right text not null default 'view'
      check (export_right in ('view', 'edit'))
    `.execute(database);
  },
};
