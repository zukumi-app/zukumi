import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** What the administration can set, and the number that counts its changes. */
const changeable = [
  'version',
  'name',
  'default_language',
  'allowed_domains',
  'allows_guests',
  'longest_link_days',
  'highest_link_right',
  'trash_days',
  'deleted_object_days',
  'automatic_version_days',
  'board_objects',
  'board_megabytes',
  'organization_megabytes',
];

export const organizationRights: Migration = {
  up: async (database) => {
    await sql`revoke update on organization from zukumi_app`.execute(database);
    await sql`
      grant update (${sql.join(changeable.map((column) => sql.ref(column)))})
      on organization to zukumi_app
    `.execute(database);
  },
};
