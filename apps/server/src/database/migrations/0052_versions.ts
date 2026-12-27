import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** The contents are JSON like everywhere else, so that single objects can be removed for good. */
export const versions: Migration = {
  up: async (database) => {
    await sql`
      create table board_version (
        id uuid primary key,
        board_id uuid not null references board on delete cascade,
        seq bigint not null,
        kind text not null check (kind in ('automatic', 'named', 'before_restore')),
        name text check (char_length(name) between 1 and 120),
        created_at timestamptz not null,
        created_by uuid,
        objects jsonb not null,
        check ((kind = 'named') = (name is not null))
      )
    `.execute(database);
    await sql`
      create index board_version_by_time on board_version (board_id, created_at desc, id)
    `.execute(database);
    await sql`
      grant select, insert, update (kind, name), delete on board_version to zukumi_app
    `.execute(database);
    await sql`
      grant select, update (objects), delete on board_version to zukumi_keeper
    `.execute(database);
    await sql`
      grant select (automatic_version_days) on organization to zukumi_keeper
    `.execute(database);
  },
};
