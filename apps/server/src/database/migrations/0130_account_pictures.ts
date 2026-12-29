import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

const grants = [
  'select, insert, delete on account_picture to zukumi_app',
  // Leaves the file of a picture alone as long as it is in use.
  'select (id) on account_picture to zukumi_keeper',
];

export const accountPictures: Migration = {
  up: async (database) => {
    // Every new picture has an id of its own, so nobody mistakes it for the one before.
    await sql`
      create table account_picture (
        id uuid primary key,
        account_id uuid not null unique references account on delete cascade,
        type text not null check (type in ('image/png', 'image/jpeg', 'image/webp')),
        bytes integer not null,
        sha256 bytea not null
      )
    `.execute(database);
    // As with the logos of teams, also when a picture goes together with its account.
    await sql`
      create trigger order_picture_file after delete on account_picture
      for each row execute function order_template_files()
    `.execute(database);
    for (const grant of grants) await sql`grant ${sql.raw(grant)}`.execute(database);
  },
};
