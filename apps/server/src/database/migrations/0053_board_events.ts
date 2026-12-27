import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const boardEvents: Migration = {
  up: async (database) => {
    await sql`
      create table board_event (
        id uuid primary key,
        board_id uuid not null references board on delete cascade,
        happened_at timestamptz not null,
        person_id uuid not null,
        subject_id uuid,
        happening jsonb not null
      )
    `.execute(database);
    await sql`
      create index board_event_by_time on board_event (board_id, happened_at desc, id)
    `.execute(database);
    await sql`grant select, insert on board_event to zukumi_app`.execute(database);
  },
};
