import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Finds them by age, without learning which reason the administration has given. */
const keeperGrants = [
  'select (id, asked_at), delete on access_request',
  'select (board_id, account_id, until), delete on admin_visit',
];

export const requestRetention: Migration = {
  up: async (database) => {
    await sql`create index access_request_by_age on access_request (asked_at)`.execute(database);
    await sql`create index admin_visit_by_end on admin_visit (until)`.execute(database);
    for (const grant of keeperGrants) {
      await sql`grant ${sql.raw(grant)} to zukumi_keeper`.execute(database);
    }
  },
};
