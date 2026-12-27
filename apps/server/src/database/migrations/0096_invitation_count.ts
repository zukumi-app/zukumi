import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const invitationCount: Migration = {
  up: async (database) => {
    // At most one row for each person, so that nobody can fill the table.
    await sql`
      create table invitation_count (
        account_id uuid primary key references account on delete cascade,
        counted_from timestamptz not null,
        invitations integer not null,
        not_found integer not null
      )
    `.execute(database);
    await sql`grant select, insert, update on invitation_count to zukumi_app`.execute(database);
    await sql`
      grant select (account_id, counted_from), delete on invitation_count to zukumi_keeper
    `.execute(database);
  },
};
