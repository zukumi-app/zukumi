import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const periods: Migration = {
  up: async (database) => {
    // Only for as long as a request may be repeated. Afterwards nothing tells when a board was created.
    await sql`
      alter table board
        alter column creation_key drop not null,
        add column creation_key_at timestamptz default now()
    `.execute(database);
    await sql`
      grant select (creation_key_at), update (creation_key, creation_key_at) on board
      to zukumi_keeper
    `.execute(database);

    // Neither the server nor the keeper may change it, only whoever runs the installation.
    await sql`
      alter table organization
        add column audit_months integer not null default 12 check (audit_months between 1 and 12)
    `.execute(database);
    await sql`grant select (audit_months) on organization to zukumi_keeper`.execute(database);
    await sql`drop policy keeper_expires on audit_event`.execute(database);
    await sql`
      create policy keeper_expires on audit_event for delete to zukumi_keeper using (
        happened_at < now() - make_interval(months => (select max(audit_months) from organization))
        or (action in ('sign_in', 'sign_in_failed') and happened_at < now() - interval '90 days')
      )
    `.execute(database);
  },
};
