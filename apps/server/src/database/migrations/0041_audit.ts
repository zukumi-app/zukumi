import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const audit: Migration = {
  up: async (database) => {
    await sql`
      create table audit_event (
        id uuid primary key,
        happened_at timestamptz not null,
        actor_id uuid,
        action text not null,
        target_type text not null,
        target_id uuid,
        before jsonb,
        after jsonb
      )
    `.execute(database);
    await sql`create index audit_event_by_time on audit_event (happened_at, id)`.execute(database);
    await sql`
      create index audit_event_by_actor on audit_event (actor_id, happened_at)
    `.execute(database);

    await sql`grant select, insert on audit_event to zukumi_app`.execute(database);
    await sql`grant select, delete on audit_event to zukumi_keeper`.execute(database);

    // Rules of the database, so that not even a faulty keeper can remove a young entry.
    await sql`alter table audit_event enable row level security`.execute(database);
    await sql`
      create policy app_reads on audit_event for select to zukumi_app using (true)
    `.execute(database);
    await sql`
      create policy app_adds on audit_event for insert to zukumi_app with check (true)
    `.execute(database);
    await sql`
      create policy keeper_reads on audit_event for select to zukumi_keeper using (true)
    `.execute(database);
    await sql`
      create policy keeper_expires on audit_event for delete to zukumi_keeper using (
        happened_at < now() - interval '12 months'
        or (action in ('sign_in', 'sign_in_failed') and happened_at < now() - interval '90 days')
      )
    `.execute(database);
  },
};
