import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * Nobody here has created them, and that is no secret. Only templates with a note of a round without
 * names are different. Nobody knows that of those there are, so they count as such.
 */
export const objectsFromTemplates: Migration = {
  up: async (database) => {
    await sql`
      alter table object_info
        add column is_from_template boolean not null default false,
        add check (not is_from_template or (not is_sealed and created_at is null))
    `.execute(database);
    await sql`
      alter table template add column has_anonymous boolean not null default true
    `.execute(database);
  },
};
