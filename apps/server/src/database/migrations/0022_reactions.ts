import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** People are accounts or guests, so their column refers to no table. */
export const reactions: Migration = {
  up: async (database) => {
    await sql`
      create table note_reaction (
        board_id uuid not null references board on delete cascade,
        object_id uuid not null,
        person_id uuid not null,
        emoji text not null,
        cleared_in uuid,
        primary key (board_id, object_id, person_id)
      )
    `.execute(database);
    await sql`
      create index note_reaction_by_clearing on note_reaction (board_id, cleared_in)
      where cleared_in is not null
    `.execute(database);
    await sql`
      grant select, insert, update, delete on note_reaction to zukumi_app
    `.execute(database);
  },
};
