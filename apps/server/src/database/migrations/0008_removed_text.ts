import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const removedText: Migration = {
  up: async (database) => {
    // Texts of removed rows, columns and other entries, to bring them back with the entry.
    await sql`
      create table removed_text (
        board_id uuid not null references board on delete cascade,
        object_id uuid not null,
        field text not null,
        text jsonb not null,
        removed_at timestamptz not null,
        primary key (board_id, object_id, field)
      )
    `.execute(database);
    await sql`create index removed_text_by_time on removed_text (removed_at)`.execute(database);
    await sql`
      grant select, insert, update on removed_text to zukumi_app
    `.execute(database);
  },
};
