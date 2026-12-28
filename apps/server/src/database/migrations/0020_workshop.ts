import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** People are accounts or guests, so their columns refer to no table. */
export const workshop: Migration = {
  up: async (database) => {
    await sql`
      alter table board
        add column workshop_version integer not null default 0,
        add column moderation text not null default 'editors'
          check (moderation in ('editors', 'named'))
    `.execute(database);
    await createWorkshop(database);
    await createFacilitators(database);
  },
};

async function createWorkshop(database: Kysely<unknown>): Promise<void> {
  await sql`
    create table workshop (
      board_id uuid primary key references board on delete cascade,
      moderator_id uuid,
      moderator_seen_at timestamptz,
      open_until timestamptz,
      brief text,
      tools jsonb,
      current_step uuid,
      turns jsonb,
      presentation jsonb,
      timer_ends_at timestamptz,
      timer_remaining_ms integer,
      timer_duration_ms integer
    )
  `.execute(database);
  await sql`grant select, insert, update on workshop to zukumi_app`.execute(database);

  await sql`
    create table agenda_step (
      board_id uuid not null references board on delete cascade,
      id uuid not null,
      position integer not null,
      brief text not null,
      frame_id uuid,
      duration_ms integer,
      tools jsonb,
      activity jsonb not null,
      primary key (board_id, id),
      unique (board_id, position)
    )
  `.execute(database);
  await sql`grant select, insert, delete on agenda_step to zukumi_app`.execute(database);
}

async function createFacilitators(database: Kysely<unknown>): Promise<void> {
  await sql`
    create table board_facilitator (
      board_id uuid not null references board on delete cascade,
      person_id uuid not null,
      primary key (board_id, person_id)
    )
  `.execute(database);
  await sql`grant select, insert, delete on board_facilitator to zukumi_app`.execute(database);

  await sql`
    create table presenter_note (
      board_id uuid not null references board on delete cascade,
      frame_id uuid not null,
      person_id uuid not null,
      text text not null,
      primary key (board_id, frame_id, person_id)
    )
  `.execute(database);
  await sql`
    grant select, insert, update, delete on presenter_note to zukumi_app
  `.execute(database);
}
