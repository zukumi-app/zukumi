import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Links and guests can be deleted, but neither names nor secrets can be read. */
const keeperGrants = [
  'select (id, expires_at), delete on share_link',
  'select (id, link_id, seen_at) on guest',
  'select (guest_id) on session',
  'insert on former_person',
];

export const guestRetention: Migration = {
  up: async (database) => {
    for (const grant of keeperGrants) {
      await sql`grant ${sql.raw(grant)} to zukumi_keeper`.execute(database);
    }
  },
};
