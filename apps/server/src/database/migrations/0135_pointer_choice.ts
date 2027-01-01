import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

const recorded =
  'allowed_domains,allows_guests,allows_hiding_pointer,automatic_version_days,deleted_object_days,highest_link_right,longest_link_days,trash_days';

/**
 * Whether people may keep the place of their pointer from others, as everybody could so far. The list
 * for the time after a recovery names it too, so that no pointer appears that may be hidden by then.
 */
export const pointerChoice: Migration = {
  up: async (database) => {
    await sql`
      alter table organization add column allows_hiding_pointer boolean not null default true
    `.execute(database);
    await sql`grant update (allows_hiding_pointer) on organization to zukumi_app`.execute(database);
    const named = (prefix: string) =>
      sql.join(recorded.split(',').map((name) => sql.ref(`${prefix}${name}`)));
    await sql`
      create or replace trigger record_change after update of ${named('')} on organization
      for each row when (
        (${named('old.')}) is distinct from (${named('new.')}) and pg_trigger_depth() = 0
      )
      execute function record_recovery('id', ${sql.lit(recorded)})
    `.execute(database);
    await sql`
      create or replace trigger record_deletion after delete on organization
      for each row when (pg_trigger_depth() = 0)
      execute function record_recovery('id', ${sql.lit(recorded)})
    `.execute(database);
  },
};
