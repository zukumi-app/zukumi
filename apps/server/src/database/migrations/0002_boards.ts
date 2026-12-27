import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const boards: Migration = {
  up: async (database) => {
    await sql`
      create table board (
        id uuid primary key,
        organization_id uuid not null references organization,
        owner_id uuid not null references account on delete cascade,
        name text not null check (char_length(name) between 1 and 120),
        language text not null,
        epoch uuid not null,
        seq bigint not null default 0,
        version integer not null default 1,
        access_version integer not null default 1,
        creation_key uuid not null,
        last_used_month date,
        unique (owner_id, creation_key)
      )
    `.execute(database);

    await sql`
      create table board_access (
        board_id uuid not null references board on delete cascade,
        account_id uuid not null references account on delete cascade,
        access_right text not null check (access_right in ('view', 'comment', 'edit', 'full')),
        primary key (board_id, account_id)
      )
    `.execute(database);
    await sql`create index board_access_by_account on board_access (account_id)`.execute(database);

    await sql`
      create table board_visit (
        account_id uuid not null references account on delete cascade,
        board_id uuid not null references board on delete cascade,
        visited_at timestamptz not null,
        view jsonb not null,
        primary key (account_id, board_id)
      )
    `.execute(database);
    await sql`
      create index board_visit_by_time on board_visit (account_id, visited_at desc, board_id)
    `.execute(database);
    await sql`create index board_visit_by_board on board_visit (board_id)`.execute(database);
  },
};
