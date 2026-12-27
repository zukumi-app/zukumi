import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

const grants = [
  'select, insert, delete on template to zukumi_app',
  'select, insert on template_media to zukumi_app',
  // Leaves the pictures of a template alone as long as it exists, and forgets the keys of requests.
  'select (id, creation_key, created_at), update (creation_key) on template to zukumi_keeper',
];

/** Saved from boards. Without a person and a team, a template belongs to the organization. */
export const ownTemplates: Migration = {
  up: async (database) => {
    await sql`
      create table template (
        id uuid primary key,
        organization_id uuid not null references organization,
        owner_id uuid references account on delete cascade,
        team_id uuid references team on delete cascade,
        created_by uuid not null,
        -- Only for as long as a request may be repeated.
        creation_key uuid,
        created_at timestamptz not null,
        name text not null check (char_length(name) between 1 and 80),
        objects jsonb not null,
        preview jsonb not null,
        steps jsonb not null,
        unique (created_by, creation_key),
        check (owner_id is null or team_id is null)
      )
    `.execute(database);
    await sql`create index template_by_owner on template (owner_id)`.execute(database);
    await sql`create index template_by_team on template (team_id)`.execute(database);
    await sql`
      create table template_media (
        id uuid primary key,
        template_id uuid not null references template on delete cascade,
        type text not null check (type in ('image/png', 'image/jpeg', 'image/webp')),
        width integer not null,
        height integer not null,
        bytes integer not null,
        sha256 bytea not null
      )
    `.execute(database);
    await sql`
      create index template_media_by_template on template_media (template_id)
    `.execute(database);

    // Also when a template goes together with its person or team. Otherwise its files would stay.
    await sql`
      create function order_template_files() returns trigger language plpgsql as $$
      begin
        insert into deletion_order (id, kind, target, ordered_at)
        values (gen_random_uuid(), 'files', old.id, now());
        return null;
      end $$
    `.execute(database);
    await sql`
      create trigger order_template_files after delete on template
      for each row execute function order_template_files()
    `.execute(database);
    for (const grant of grants) await sql`grant ${sql.raw(grant)}`.execute(database);
  },
};
