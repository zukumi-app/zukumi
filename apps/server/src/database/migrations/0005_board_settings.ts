import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const boardSettings: Migration = {
  up: async (database) => {
    await sql`
      alter table board
      add column author_display text not null default 'on_hover'
      check (author_display in ('never', 'on_hover', 'always'))
    `.execute(database);
  },
};
