import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Without a rectangle a round takes place on the whole board. */
export const roundEverywhere: Migration = {
  up: async (database) => {
    await sql`alter table round alter column rect drop not null`.execute(database);
    await sql`alter table round add column rows_from jsonb`.execute(database);
    await sql`
      alter table round
        add constraint round_rows_everywhere check (rows_from is null or rect is null),
        add constraint round_frame_has_place check (frame_id is null or rect is not null)
    `.execute(database);
  },
};
