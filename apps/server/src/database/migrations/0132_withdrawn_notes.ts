import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/**
 * Notes when somebody deletes a hidden note or brings it back, without its text or its author. Otherwise
 * a backup from before would show a deleted one to everybody with the reveal. The reveal itself removes
 * the rows and is not noted. Runs as its owner, like the recorder of all other deletions.
 *
 * Only the day is kept, because a time could tell who has written what in an anonymous round. It is
 * rounded up, because after a recovery nobody reads what is older than the backup.
 */
export const withdrawnNotes: Migration = {
  up: async (database) => {
    await sql`
      create function record_withdrawal() returns trigger
      language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
      begin
        insert into recovery_record (happened_at, source, key, change)
        values (
          date_trunc('day', now(), 'UTC') + interval '1 day',
          tg_table_name,
          jsonb_build_object('round_id', new.round_id, 'id', new.id),
          jsonb_build_object('version', new.version, 'withdrawn', new.content is null)
        );
        return null;
      end $$
    `.execute(database);
    await sql`
      create trigger record_withdrawal after update of content on hidden_note
      for each row when ((old.content is null) <> (new.content is null))
      execute function record_withdrawal()
    `.execute(database);
  },
};
