import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

const recorded =
  'allowed_domains,allows_guests,allows_hiding_pointer,automatic_version_days,deleted_object_days,highest_link_right,longest_link_days,plugins,trash_days';

/**
 * Plugins that are on for everybody, at first none. The list for the time after a recovery names them
 * too, so that nothing comes back on that somebody has switched off by then.
 */
export const plugins: Migration = {
  up: async (database) => {
    await sql`alter table organization add column plugins text[] not null default '{}'`.execute(
      database,
    );
    await sql`grant update (plugins) on organization to zukumi_app`.execute(database);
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
