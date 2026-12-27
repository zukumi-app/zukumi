import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const nameOrder: Migration = {
  up: async (database) => {
    // The rules every browser uses for names: neutral between languages, with digits as numbers.
    await sql`create collation name_order (provider = icu, locale = 'und-u-kn-true')`.execute(
      database,
    );
    await sql`
      create index account_in_name_order
      on account (organization_id, display_name collate name_order, id)
    `.execute(database);
    await sql`drop index account_by_name`.execute(database);
  },
};
