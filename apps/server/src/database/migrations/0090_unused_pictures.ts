import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

const grants = [
  // Whoever sends a picture once more is about to use it.
  'update (unused_since) on media to zukumi_app',
  'select (id, board_id, sha256, unused_since), update (unused_since), delete on media to zukumi_keeper',
  // Tells whether somebody has changed the board during the search.
  'select (seq) on board to zukumi_keeper',
  // Pictures of hidden contents are in use, too.
  'select (board_id, object) on withheld_object to zukumi_keeper',
  'select (board_id, secret_pictures) on withheld_part to zukumi_keeper',
];

export const unusedPictures: Migration = {
  up: async (database) => {
    await sql`alter table media add column unused_since timestamptz`.execute(database);
    await sql`
      create index media_unused on media (unused_since) where unused_since is not null
    `.execute(database);
    for (const grant of grants) await sql`grant ${sql.raw(grant)}`.execute(database);
  },
};
