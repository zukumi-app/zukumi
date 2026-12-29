import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** What the server needs to ask the provider about people who are signed in. Goes with the session. */
export const providerGrants: Migration = {
  up: async (database) => {
    await sql`
      create table provider_grant (
        session_hash bytea primary key references session on delete cascade,
        sealed_token bytea not null,
        next_check_at timestamptz not null
      )
    `.execute(database);
    await sql`
      create index provider_grant_by_check on provider_grant (next_check_at)
    `.execute(database);
    await sql`
      grant select, insert, update (sealed_token, next_check_at) on provider_grant to zukumi_app
    `.execute(database);
  },
};
