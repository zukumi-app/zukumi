import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const assigning: Migration = {
  up: async (database) => {
    await sql`
      alter table board add column allows_assigning boolean not null default false
    `.execute(database);
    await sql`
      alter table template add column allows_assigning boolean not null default false
    `.execute(database);

    // Where people assign already, nothing changes. Quotes within a text are escaped, so that no text
    // looks like the property. Changes that are newer than the snapshot stand in the entries.
    await sql`
      update board set allows_assigning = true
      where exists (
        select from board_snapshot as snapshot
        where snapshot.board_id = board.id and snapshot.objects::text like '%"assignee": "%'
      ) or exists (
        select from board_entry as entry
        where entry.board_id = board.id and entry.operations::text like '%"assignee": "%'
      )
    `.execute(database);
  },
};
