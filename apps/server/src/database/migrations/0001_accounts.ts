import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const accounts: Migration = {
  up: async (database) => {
    await sql`
      create table organization (
        id uuid primary key,
        name text not null,
        default_language text not null
      )
    `.execute(database);

    await sql`
      create table account (
        id uuid primary key,
        organization_id uuid not null references organization,
        issuer text not null,
        subject text not null,
        display_name text not null,
        color text not null,
        role text not null check (role in ('owner', 'admin', 'member', 'guest')),
        created_at timestamptz not null,
        unique (issuer, subject)
      )
    `.execute(database);
    await sql`
      create index account_by_name
      on account (organization_id, display_name collate "und-x-icu", id)
    `.execute(database);

    await sql`
      create table session (
        token_hash bytea primary key,
        account_id uuid not null references account on delete cascade,
        created_at timestamptz not null,
        expires_at timestamptz not null
      )
    `.execute(database);
    await sql`create index session_by_account on session (account_id)`.execute(database);
    await sql`create index session_by_expiry on session (expires_at)`.execute(database);

    await sql`
      create table preference (
        account_id uuid primary key references account on delete cascade,
        data jsonb not null,
        updated_at timestamptz not null
      )
    `.execute(database);
  },
};
