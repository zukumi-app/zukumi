import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** When a board went to the trash, when its last version was made and what it no longer remembers. */
export const boardLife: Migration = {
  up: async (database) => {
    await sql`
      alter table board
        add column trashed_at timestamptz,
        add column versioned_at timestamptz,
        add column forgotten_seq bigint not null default 0
    `.execute(database);
    await sql`
      create index board_in_trash on board (trashed_at) where trashed_at is not null
    `.execute(database);
    // Decides by the time in the trash and notes which deletions the board has forgotten.
    await sql`
      grant select (trashed_at, forgotten_seq), update (forgotten_seq) on board to zukumi_keeper
    `.execute(database);
  },
};
