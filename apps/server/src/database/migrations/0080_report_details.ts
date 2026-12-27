import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** The moment of a report would tell who has made it, so only a later one is stored. */
export const reportDetails: Migration = {
  up: async (database) => {
    await sql`alter table report rename column created_at to shown_at`.execute(database);
    await sql`
      alter table report
        add column is_told boolean not null default false,
        add column thread_id uuid references comment_thread on delete cascade,
        add column comment_id uuid references comment on delete cascade,
        alter column object_id drop not null,
        add check (num_nonnulls(object_id, comment_id) = 1),
        add check ((thread_id is null) = (comment_id is null))
    `.execute(database);
    await sql`
      create unique index report_open_comment on report (comment_id) where resolved_at is null
    `.execute(database);
    await sql`create index report_untold on report (shown_at) where not is_told`.execute(database);
  },
};
