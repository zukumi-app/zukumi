import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

const grants = {
  organization: 'select',
  share_link: 'select, insert, update',
  share_link_use: 'select, insert',
  guest: 'select, insert, update',
} as const;

export const sharing: Migration = {
  up: async (database) => {
    await sql`
      alter table organization add column allows_guests boolean not null default true
    `.execute(database);
    await sql`alter table board add column start_view jsonb`.execute(database);
    await createLinks(database);
    await createGuests(database);
    for (const [table, rights] of Object.entries(grants)) {
      await sql`grant ${sql.raw(rights)} on ${sql.table(table)} to zukumi_app`.execute(database);
    }
  },
};

async function createLinks(database: Kysely<unknown>): Promise<void> {
  await sql`
    create table share_link (
      id uuid primary key,
      board_id uuid not null references board on delete cascade,
      token_hash bytea not null unique,
      access_right text not null check (access_right in ('view', 'comment', 'edit')),
      created_by uuid not null references account on delete cascade,
      created_at timestamptz not null,
      expires_at timestamptz not null,
      revoked_at timestamptz,
      replaced_at timestamptz
    )
  `.execute(database);
  await sql`create index share_link_by_board on share_link (board_id)`.execute(database);
  await sql`create index share_link_by_creator on share_link (created_by)`.execute(database);

  await sql`
    create table share_link_use (
      link_id uuid not null references share_link on delete cascade,
      account_id uuid not null references account on delete cascade,
      used_at timestamptz not null,
      primary key (link_id, account_id)
    )
  `.execute(database);
  await sql`create index share_link_use_by_account on share_link_use (account_id)`.execute(
    database,
  );
}

async function createGuests(database: Kysely<unknown>): Promise<void> {
  await sql`
    create table guest (
      id uuid primary key,
      link_id uuid not null references share_link on delete cascade,
      name text check (char_length(name) between 1 and 60),
      color text not null,
      preferences jsonb not null,
      view jsonb,
      created_at timestamptz not null,
      seen_at timestamptz not null,
      removed_at timestamptz
    )
  `.execute(database);
  await sql`create index guest_by_link on guest (link_id, created_at)`.execute(database);

  await sql`
    alter table session
      alter column account_id drop not null,
      add column guest_id uuid references guest on delete cascade,
      add check (num_nonnulls(account_id, guest_id) = 1)
  `.execute(database);
  await sql`create index session_by_guest on session (guest_id)`.execute(database);
}
