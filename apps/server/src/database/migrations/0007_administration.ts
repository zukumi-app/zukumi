import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const administration: Migration = {
  up: async (database) => {
    // A deletion can be taken back until its time has come. Until then the account stays blocked.
    await sql`
      alter table account
        add column email text,
        add column blocked_at timestamptz,
        add column deletion_at timestamptz,
        add check (deletion_at is null or blocked_at is not null)
    `.execute(database);
    await sql`
      grant update (role, blocked_at, deletion_at) on account to zukumi_app
    `.execute(database);

    await sql`
      alter table organization
        add column version integer not null default 0,
        add column allowed_domains text[] not null default '{}',
        add column longest_link_days integer not null default 90
          check (longest_link_days between 1 and 90),
        add column highest_link_right text not null default 'edit'
          check (highest_link_right in ('view', 'comment', 'edit')),
        add column trash_days integer not null default 30 check (trash_days between 1 and 30),
        add column deleted_object_days integer not null default 30
          check (deleted_object_days between 1 and 30),
        add column automatic_version_days integer not null default 30
          check (automatic_version_days between 7 and 30),
        add column board_objects integer not null default 20000
          check (board_objects between 1 and 20000),
        add column board_megabytes integer not null default 500
          check (board_megabytes between 1 and 500),
        add column organization_megabytes integer not null default 20480
          check (organization_megabytes between 1 and 20480)
    `.execute(database);
    await sql`grant select, update on organization to zukumi_app`.execute(database);

    // Lets others see that somebody was here, but not who.
    await sql`
      create table former_person (
        id uuid primary key,
        kind text not null check (kind in ('member', 'guest'))
      )
    `.execute(database);
    await sql`grant select on former_person to zukumi_app`.execute(database);
  },
};
