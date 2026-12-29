import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * The end of a link stays the end of all access. Before that, it can be lowered to viewing, and it can
 * lapse as long as nobody has used it. Links from before do neither.
 */
export const linkTerms: Migration = {
  up: async (database) => {
    await sql`
      alter table share_link
        add column view_only_from timestamptz,
        add column unused_until timestamptz
    `.execute(database);
    // The session of a guest ends with the link, also if the link gets another end.
    await sql`grant update (expires_at) on session to zukumi_app`.execute(database);
  },
};
