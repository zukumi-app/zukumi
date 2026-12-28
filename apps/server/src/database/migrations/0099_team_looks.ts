import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

const grants = [
  'select, insert, delete on team_logo to zukumi_app',
  // Leaves the file of a logo alone as long as it is in use.
  'select (id) on team_logo to zukumi_keeper',
];

export const teamLooks: Migration = {
  up: async (database) => {
    await sql`alter table team add column icon text`.execute(database);
    // Every new picture has an id of its own, so nobody mistakes it for the one before.
    await sql`
      create table team_logo (
        id uuid primary key,
        team_id uuid not null unique references team on delete cascade,
        type text not null check (type in ('image/png', 'image/jpeg', 'image/webp')),
        bytes integer not null,
        sha256 bytea not null
      )
    `.execute(database);
    // As with the pictures of templates, also when a logo goes together with its team.
    await sql`
      create trigger order_logo_file after delete on team_logo
      for each row execute function order_template_files()
    `.execute(database);
    for (const grant of grants) await sql`grant ${sql.raw(grant)}`.execute(database);
  },
};
