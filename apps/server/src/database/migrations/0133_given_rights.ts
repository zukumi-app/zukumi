import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

const boardColumns =
  'owner_id,team_id,project_id,member_default,export_right,author_display,trashed_at,moderation';

/** Table, what identifies a row, and which values matter. */
const given = [
  ['board_access', 'board_id,account_id', 'access_right'],
  ['board_facilitator', 'board_id,person_id', ''],
  ['project_access', 'project_id,account_id', 'access_right'],
] as const;

/**
 * The list for the time after a recovery also names rights given to somebody for the first time, because
 * such an entry can also lower or withdraw what the team gives, and who may moderate a board.
 */
export const givenRights: Migration = {
  up: async (database) => {
    await sql`
      create or replace function record_recovery() returns trigger
      language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
      declare
        current jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
      begin
        insert into recovery_record (happened_at, source, key, change)
        -- A change may have waited for another one that began later.
        select clock_timestamp(), tg_table_name,
          (
            select jsonb_object_agg(name, current -> name)
            from unnest(string_to_array(tg_argv[0], ',')) as name
          ),
          -- Empty if the row says everything by being there.
          case when tg_op <> 'DELETE' then (
            select coalesce(jsonb_object_agg(name, current -> name), '{}')
            from unnest(string_to_array(tg_argv[1], ',')) as name
          ) end;
        return null;
      end $$
    `.execute(database);
    for (const [table, key, columns] of given) {
      await sql`
        create trigger record_given after insert on ${sql.table(table)}
        for each row when (pg_trigger_depth() = 0)
        execute function record_recovery(${sql.lit(key)}, ${sql.lit(columns)})
      `.execute(database);
    }
    const named = (prefix: string) =>
      sql.join(boardColumns.split(',').map((name) => sql.ref(`${prefix}${name}`)));
    await sql`
      create or replace trigger record_change after update of ${named('')} on board
      for each row when (
        (${named('old.')}) is distinct from (${named('new.')}) and pg_trigger_depth() = 0
      )
      execute function record_recovery('id', ${sql.lit(boardColumns)})
    `.execute(database);
    await sql`
      create or replace trigger record_deletion after delete on board
      for each row when (pg_trigger_depth() = 0)
      execute function record_recovery('id', ${sql.lit(boardColumns)})
    `.execute(database);
  },
};
