import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Finds by object what belongs to one that is gone, without reading it. */
const grants = [
  'select (board_id, object_id), delete on note_reaction',
  'select (board_id, frame_id) on presenter_note',
  'select (object_id) on withheld_object',
];

export const leftTraces: Migration = {
  up: async (database) => {
    for (const grant of grants) {
      await sql`grant ${sql.raw(grant)} to zukumi_keeper`.execute(database);
    }
  },
};
