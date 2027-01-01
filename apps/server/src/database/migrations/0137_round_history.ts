import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Finds the last rounds of a board without reading all earlier ones, which every change asks for. */
export const roundHistory: Migration = {
  up: async (database) => {
    await sql`create index round_by_reveal on round (board_id, shown_at)`.execute(database);
  },
};
