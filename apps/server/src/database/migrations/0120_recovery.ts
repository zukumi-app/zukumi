import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

const all = 'true';
/** What the keeper removes after a period, it removes again by itself. */
const notByPeriod = "current_user <> 'zukumi_keeper'";

/** Table, what identifies a row, which new values matter, and when. */
const sources = [
  ['account', 'id', 'role,blocked_at,deletion_at', all],
  [
    'board',
    'id',
    'owner_id,team_id,project_id,member_default,export_right,author_display,trashed_at',
    all,
  ],
  ['board_access', 'board_id,account_id', 'access_right', all],
  ['board_facilitator', 'board_id,person_id', '', all],
  ['board_version', 'id', '', notByPeriod],
  ['comment', 'id', 'deleted_at,deleted_by', notByPeriod],
  ['guest', 'id', 'removed_at', notByPeriod],
  [
    'organization',
    'id',
    'allowed_domains,allows_guests,automatic_version_days,deleted_object_days,highest_link_right,longest_link_days,trash_days',
    all,
  ],
  ['project', 'id', '', all],
  ['project_access', 'project_id,account_id', 'access_right', all],
  ['round', 'id', 'shown_at', all],
  [
    'share_link',
    'id',
    'access_right,expires_at,view_only_from,unused_until,revoked_at,replaced_at',
    notByPeriod,
  ],
  ['team', 'id', '', all],
  ['team_member', 'team_id,account_id', 'role', all],
  ['template', 'id', '', all],
  ['vote', 'id', 'closed_at', all],
] as const;

/** Reads everything, also what rules for single rows protect, but changes nothing. */
async function createRole(database: Kysely<unknown>): Promise<void> {
  await sql`
    do $$ begin
      create role zukumi_backup login bypassrls;
      grant pg_read_all_data to zukumi_backup;
    exception when duplicate_object or unique_violation then
      null;
    end $$
  `.execute(database);
}

async function createList(database: Kysely<unknown>): Promise<void> {
  await sql`
    create table recovery_record (
      id bigint generated always as identity primary key,
      happened_at timestamptz not null,
      source text not null,
      key jsonb not null,
      -- Without one, the row is gone.
      change jsonb
    )
  `.execute(database);
  await sql`grant delete on recovery_record to zukumi_backup`.execute(database);
  await sql`
    grant select (id, happened_at), delete on recovery_record to zukumi_keeper
  `.execute(database);
}

/**
 * Runs as its owner, so that nobody else can write to the list or needs a right to it. Temporary tables
 * come last, so that nobody can put one in place of the list.
 */
async function createRecorder(database: Kysely<unknown>): Promise<void> {
  await sql`
    create function record_recovery() returns trigger
    language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
    declare
      current jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
    begin
      insert into recovery_record (happened_at, source, key, change)
      select now(), tg_table_name,
        (
          select jsonb_object_agg(name, current -> name)
          from unnest(string_to_array(tg_argv[0], ',')) as name
        ),
        case when tg_op = 'UPDATE' then (
          select jsonb_object_agg(name, current -> name)
          from unnest(string_to_array(tg_argv[1], ',')) as name
        ) end;
      return null;
    end $$
  `.execute(database);
}

/** What goes along with something else does so again. Only the first deletion counts. */
async function follow(database: Kysely<unknown>, source: (typeof sources)[number]): Promise<void> {
  const [table, key, columns, condition] = source;
  const names = sql.join([sql.lit(key), sql.lit(columns)]);
  const isCounted = sql.raw(`pg_trigger_depth() = 0 and ${condition}`);
  await sql`
    create trigger record_deletion after delete on ${sql.table(table)}
    for each row when (${isCounted}) execute function record_recovery(${names})
  `.execute(database);
  if (columns === '') return;
  const named = (prefix: string) =>
    sql.join(columns.split(',').map((name) => sql.ref(`${prefix}${name}`)));
  await sql`
    create trigger record_change after update of ${named('')} on ${sql.table(table)}
    for each row when ((${named('old.')}) is distinct from (${named('new.')}) and ${isCounted})
    execute function record_recovery(${names})
  `.execute(database);
}

/**
 * Notes every deletion and every change of a right in the same transaction. A backup from before does
 * not know of it, so the list has to be kept apart from the database and applied after a recovery.
 */
export const recovery: Migration = {
  up: async (database) => {
    await createRole(database);
    await createList(database);
    await createRecorder(database);
    for (const source of sources) await follow(database, source);
    await sql`
      create trigger record_order after insert on deletion_order
      for each row when (new.kind = 'objects')
      execute function record_recovery('board_id,objects', '')
    `.execute(database);
  },
};
