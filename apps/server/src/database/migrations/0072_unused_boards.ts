import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

const keeperGrants = [
  'select (team_id, account_id, role) on team_member',
  'select (owner_id, team_id, last_used_month, unused_notice_at, version, access_version) on board',
  'update (trashed_at, unused_notice_at, version, access_version) on board',
  'insert (id, person_id, kind, board_id, created_at) on notification',
];

export const unusedBoards: Migration = {
  up: async (database) => {
    // Since when the owner knows that the board goes to the trash if nobody uses it.
    await sql`alter table board add column unused_notice_at timestamptz`.execute(database);
    // Making a board counts as using it, otherwise one that nobody opens would stay forever.
    await sql`
      alter table board
        alter column last_used_month set default date_trunc('month', now() at time zone 'UTC')::date
    `.execute(database);
    await sql`update board set last_used_month = default where last_used_month is null`.execute(
      database,
    );
    await sql`create index board_by_last_use on board (last_used_month)`.execute(database);
    for (const grant of keeperGrants) {
      await sql`grant ${sql.raw(grant)} to zukumi_keeper`.execute(database);
    }

    // Checks the periods with the clock of the database. The keeper can never take a board out again.
    await sql`
      create function protect_used_board() returns trigger language plpgsql as $$
      begin
        if current_user = 'zukumi_keeper' and (
          old.trashed_at is not null
          or new.trashed_at is null
          or old.unused_notice_at is null
          or old.unused_notice_at > now() - interval '90 days'
          or old.last_used_month is null
          or old.last_used_month + interval '25 months' > now() at time zone 'UTC'
        ) then
          raise insufficient_privilege using message = 'The board is in use or nobody was told';
        end if;
        return new;
      end $$
    `.execute(database);
    await sql`
      create trigger protect_used_board before update of trashed_at on board
      for each row execute function protect_used_board()
    `.execute(database);
  },
};
