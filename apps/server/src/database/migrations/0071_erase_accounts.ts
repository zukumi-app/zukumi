import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Enough to find and delete what belongs to a person, but not to read names or contents. */
const keeperGrants = [
  // Locking an account takes the right to change some column of it, and this one does no harm.
  'select (id, organization_id, role, blocked_at, deletion_at), update (color), delete on account',
  'select (owner_id) on board',
  'select (team_id, account_id, role) on team_member',
  // Only to lock them.
  'select (id), update (color) on team',
  'insert on former_person',
  'insert on audit_event',
  'select (person_id), delete on board_facilitator',
  'select (person_id), delete on comment_read',
  'select (person_id), delete on notification',
  'select (person_id), delete on presenter_note',
  'select (person_id), delete on vote_choice',
  'select (person_id), delete on vote_done',
  'select (moderator_id), update (moderator_id, moderator_seen_at) on workshop',
];

export const eraseAccounts: Migration = {
  up: async (database) => {
    await sql`
      create index account_to_delete on account (deletion_at) where deletion_at is not null
    `.execute(database);
    // Orders from before had no effect, and nobody has confirmed what is lost with them. The accounts
    // stay blocked, and whoever still wants to delete one has to order it again.
    await sql`update account set deletion_at = null where deletion_at is not null`.execute(
      database,
    );
    // A link stays valid when the person who created it leaves. Only their id is left.
    await sql`
      alter table share_link drop constraint share_link_created_by_fkey
    `.execute(database);
    for (const grant of keeperGrants) {
      await sql`grant ${sql.raw(grant)} to zukumi_keeper`.execute(database);
    }
    // Checks the period with the clock of the database, as for boards.
    await sql`
      create function protect_account() returns trigger language plpgsql as $$
      begin
        if current_user = 'zukumi_keeper' and (
          old.blocked_at is null or old.deletion_at is null or old.deletion_at > now()
        ) then
          raise insufficient_privilege using message = 'The time to take it back is not over';
        end if;
        return old;
      end $$
    `.execute(database);
    await sql`
      create trigger protect_account before delete on account
      for each row execute function protect_account()
    `.execute(database);
    await sql`
      create policy keeper_adds on audit_event for insert to zukumi_keeper
      with check (action = 'account.deleted' and actor_id is null)
    `.execute(database);
  },
};
