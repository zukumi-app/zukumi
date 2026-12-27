import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const favorites: Migration = {
  up: async (database) => {
    await sql`
      create table favorite (
        account_id uuid not null references account on delete cascade,
        board_id uuid not null references board on delete cascade,
        primary key (account_id, board_id)
      )
    `.execute(database);
    await sql`create index favorite_by_board on favorite (board_id)`.execute(database);
    await sql`grant select, insert, delete on favorite to zukumi_app`.execute(database);
  },
};
