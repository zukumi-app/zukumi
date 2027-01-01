import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * Keeps the keeper from deleting too early even if its own conditions are wrong: what a recovery still
 * needs, and pictures somebody may still see. A picture skips its period only together with a deleted
 * object that shows it.
 */
const policies = [
  'keeper_reads on recovery_record for select to zukumi_keeper using (true)',
  `keeper_expires on recovery_record for delete to zukumi_keeper
    using (happened_at < now() - interval '40 days')`,
  // What the server may do with pictures is a matter of its grants.
  'app_uses on media to zukumi_app using (true) with check (true)',
  'keeper_reads on media for select to zukumi_keeper using (true)',
  `keeper_notes on media for update to zukumi_keeper using (true) with check (
    unused_since is null
    or unused_since > now() - interval '1 day'
    or exists (
      select from deleted_object
      where deleted_object.board_id = media.board_id
        and strpos(lower(deleted_object.object::text), media.id::text) > 0
    )
  )`,
  `keeper_expires on media for delete to zukumi_keeper
    using (unused_since <= now() - interval '720 hours')`,
];

export const keeperLimits: Migration = {
  up: async (database) => {
    for (const table of ['recovery_record', 'media']) {
      await sql`alter table ${sql.table(table)} enable row level security`.execute(database);
    }
    for (const policy of policies) await sql`create policy ${sql.raw(policy)}`.execute(database);
  },
};
