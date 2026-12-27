import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const requests: Migration = {
  up: async (database) => {
    // The administration has given a reason and may see the board until then.
    await sql`
      create table admin_visit (
        board_id uuid not null references board on delete cascade,
        account_id uuid not null references account on delete cascade,
        reason text not null
          check (reason in ('owner_absent', 'support_request', 'security', 'legal')),
        until timestamptz not null,
        primary key (board_id, account_id)
      )
    `.execute(database);
    await sql`create index admin_visit_by_account on admin_visit (account_id)`.execute(database);

    // Also has a row for boards that do not exist, so that nobody can tell the difference.
    await sql`
      create table access_request (
        id uuid primary key,
        account_id uuid not null references account on delete cascade,
        asked_for uuid not null,
        day date not null,
        board_id uuid references board on delete cascade,
        asked_at timestamptz not null,
        answered_at timestamptz,
        unique (account_id, asked_for, day)
      )
    `.execute(database);
    await sql`
      create index access_request_open on access_request (board_id) where answered_at is null
    `.execute(database);

    await sql`
      grant select, insert, update on admin_visit, access_request to zukumi_app
    `.execute(database);
  },
};
