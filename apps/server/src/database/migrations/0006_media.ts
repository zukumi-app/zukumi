import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const media: Migration = {
  up: async (database) => {
    await sql`
      create table media (
        id uuid primary key,
        board_id uuid not null references board on delete cascade,
        type text not null check (type in ('image/png', 'image/jpeg', 'image/webp')),
        width integer not null,
        height integer not null,
        bytes integer not null,
        sha256 bytea not null,
        created_at timestamptz not null
      )
    `.execute(database);
    await sql`create index media_by_board on media (board_id)`.execute(database);
    await sql`grant select, insert on media to zukumi_app`.execute(database);
  },
};
