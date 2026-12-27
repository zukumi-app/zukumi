import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** The server may only give orders. Only the keeper can mark them as done. */
const applicationGrants = [
  'select on deletion_order',
  'insert (id, kind, target, board_id, objects, ordered_by, ordered_at) on deletion_order',
];

const keeperGrants = [
  'select on deletion_order',
  'update (finished_at, attempts, next_attempt_at) on deletion_order',
  'select, insert on retention_run',
  // Without the hashes, sessions can be ended but not recognised.
  'select (account_id, expires_at), delete on session',
  'select, delete on board_visit',
  // Locking a board takes the right to change some column of it, and this one does no harm.
  'select (id), update (last_used_month) on board',
  'select on board_snapshot',
  'select, update (operations), delete on board_entry',
  'select, delete on deleted_object',
];

export const keeperRole: Migration = {
  up: async (database) => {
    // Roles belong to all databases of a server, so another one may have created it.
    await sql`
      do $$ begin
        create role zukumi_keeper login;
      exception when duplicate_object or unique_violation then
        null;
      end $$
    `.execute(database);

    // Refers to no other table, because an order outlives what it deletes.
    await sql`
      create table deletion_order (
        id uuid primary key,
        kind text not null check (kind in ('account', 'board', 'objects')),
        target uuid not null,
        board_id uuid,
        objects uuid[],
        ordered_by uuid,
        ordered_at timestamptz not null,
        finished_at timestamptz,
        attempts integer not null default 0,
        next_attempt_at timestamptz,
        check (kind <> 'objects' or (board_id is not null and cardinality(objects) > 0))
      )
    `.execute(database);
    await sql`
      create index deletion_order_open on deletion_order (ordered_at) where finished_at is null
    `.execute(database);

    await sql`
      create table retention_run (at timestamptz primary key, counts jsonb not null)
    `.execute(database);

    for (const grant of applicationGrants) {
      await sql`grant ${sql.raw(grant)} to zukumi_app`.execute(database);
    }
    for (const grant of keeperGrants) {
      await sql`grant ${sql.raw(grant)} to zukumi_keeper`.execute(database);
    }
  },
};
