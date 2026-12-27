import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * Hidden notes leave the database with the reveal. Until then they have neither a time nor a running
 * number, because both would tell who has written what in an anonymous round.
 */
export const rounds: Migration = {
  up: async (database) => {
    await sql`
      create table round (
        id uuid primary key,
        board_id uuid not null references board on delete cascade,
        frame_id uuid,
        rect jsonb not null,
        names text not null check (names in ('shown', 'withheld', 'anonymous')),
        others text not null check (others in ('sheets', 'count')),
        look jsonb,
        starts_at timestamptz not null,
        duration_ms integer,
        ends_at timestamptz,
        remaining_ms integer,
        shown_at timestamptz,
        claimed_until timestamptz,
        attempts integer not null default 0,
        check (names <> 'anonymous' or (others = 'count' and look is not null))
      )
    `.execute(database);
    await sql`
      create unique index round_running on round (board_id) where shown_at is null
    `.execute(database);
    await sql`create index round_by_board on round (board_id, starts_at desc)`.execute(database);
    await sql`grant select, insert, update on round to zukumi_app`.execute(database);

    await sql`
      create table hidden_note (
        round_id uuid not null references round on delete cascade,
        id uuid not null,
        owner bytea not null,
        version integer not null,
        place jsonb not null,
        look jsonb not null,
        content jsonb,
        primary key (round_id, id)
      )
    `.execute(database);
    await sql`create index hidden_note_by_owner on hidden_note (round_id, owner)`.execute(database);
    await sql`grant select, insert, update, delete on hidden_note to zukumi_app`.execute(database);

    await sql`
      create table round_done (
        round_id uuid not null references round on delete cascade,
        person_id uuid not null,
        primary key (round_id, person_id)
      )
    `.execute(database);
    await sql`grant select, insert, delete on round_done to zukumi_app`.execute(database);
  },
};
