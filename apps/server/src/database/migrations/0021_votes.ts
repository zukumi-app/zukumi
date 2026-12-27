import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Choices and reports are removed when a vote closes. After that, only sums are left. */
export const votes: Migration = {
  up: async (database) => {
    await sql`
      create table vote (
        id uuid primary key,
        board_id uuid not null references board on delete cascade,
        question text not null,
        per_person integer not null,
        per_object integer not null,
        frame_id uuid,
        guests_may_vote boolean not null,
        started_at timestamptz not null,
        ends_at timestamptz,
        remaining_ms integer,
        closed_at timestamptz,
        result jsonb,
        check ((closed_at is null) = (result is null))
      )
    `.execute(database);
    await sql`create unique index vote_open on vote (board_id) where closed_at is null`.execute(
      database,
    );
    await sql`create index vote_by_board on vote (board_id, started_at desc, id)`.execute(database);
    await sql`grant select, insert, update on vote to zukumi_app`.execute(database);

    await sql`
      create table vote_choice (
        vote_id uuid not null references vote on delete cascade,
        person_id uuid not null,
        object_id uuid not null,
        votes integer not null check (votes > 0),
        primary key (vote_id, person_id, object_id)
      )
    `.execute(database);
    await sql`grant select, insert, update, delete on vote_choice to zukumi_app`.execute(database);

    await sql`
      create table vote_done (
        vote_id uuid not null references vote on delete cascade,
        person_id uuid not null,
        primary key (vote_id, person_id)
      )
    `.execute(database);
    await sql`grant select, insert, delete on vote_done to zukumi_app`.execute(database);
  },
};
