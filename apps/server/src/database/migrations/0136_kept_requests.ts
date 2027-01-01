import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * A request outlives its board and then looks like one for a board that never existed. Otherwise it would
 * be missing among the data of the person, and that would tell them that there was such a board.
 */
export const keptRequests: Migration = {
  up: async (database) => {
    await sql`
      alter table access_request
        drop constraint access_request_board_id_fkey,
        add constraint access_request_board_id_fkey
          foreign key (board_id) references board on delete set null
    `.execute(database);
  },
};
