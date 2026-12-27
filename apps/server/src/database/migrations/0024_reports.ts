import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Nothing here says who has reported an object. */
export const reports: Migration = {
  up: async (database) => {
    await sql`
      create table report (
        id uuid primary key,
        board_id uuid not null references board on delete cascade,
        object_id uuid not null,
        created_at timestamptz not null,
        resolved_at timestamptz
      )
    `.execute(database);
    await sql`
      create unique index report_open on report (board_id, object_id) where resolved_at is null
    `.execute(database);
    await sql`grant select, insert, update on report to zukumi_app`.execute(database);
  },
};
