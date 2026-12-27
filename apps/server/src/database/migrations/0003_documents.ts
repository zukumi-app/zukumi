import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const documents: Migration = {
  up: async (database) => {
    await sql`
      create table board_entry (
        board_id uuid not null references board on delete cascade,
        seq bigint not null,
        transaction_id uuid not null,
        operations jsonb not null,
        overruled jsonb not null,
        created_at timestamptz not null,
        primary key (board_id, seq),
        unique (board_id, transaction_id)
      )
    `.execute(database);
    await sql`create index board_entry_by_age on board_entry (created_at)`.execute(database);

    await sql`
      create table board_snapshot (
        board_id uuid primary key references board on delete cascade,
        seq bigint not null,
        objects jsonb not null,
        created_at timestamptz not null
      )
    `.execute(database);

    await sql`
      create table deleted_object (
        board_id uuid not null references board on delete cascade,
        object_id uuid not null,
        seq bigint not null,
        object jsonb not null,
        deleted_at timestamptz not null,
        primary key (board_id, object_id)
      )
    `.execute(database);
    await sql`create index deleted_object_by_seq on deleted_object (board_id, seq)`.execute(
      database,
    );
    await sql`create index deleted_object_by_age on deleted_object (deleted_at)`.execute(database);
  },
};
