import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Links may be valid for up to a year. An organization that is there keeps the limit it has. */
export const longerLinks: Migration = {
  up: async (database) => {
    await sql`
      alter table organization
        alter column longest_link_days set default 365,
        drop constraint organization_longest_link_days_check,
        add constraint organization_longest_link_days_check
          check (longest_link_days between 1 and 365)
    `.execute(database);
  },
};
