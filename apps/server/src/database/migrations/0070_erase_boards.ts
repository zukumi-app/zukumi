import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

const keeperGrants = [
  'select (organization_id), delete on board',
  'select (id, trash_days, deleted_object_days) on organization',
  // For boards whose time in the trash is over. Cannot claim that somebody has ordered it.
  'insert (id, kind, target, board_id, ordered_at) on deletion_order',
  // Finds texts by their object and age, without reading them.
  'select (board_id, object_id, field, removed_at), delete on removed_text',
];

export const eraseBoards: Migration = {
  up: async (database) => {
    for (const grant of keeperGrants) {
      await sql`grant ${sql.raw(grant)} to zukumi_keeper`.execute(database);
    }

    // Rules of the database, so that not even a keeper with a wrong clock can delete a board too early.
    // It cannot pretend that a person has ordered it.
    await sql`
      create function protect_board() returns trigger language plpgsql as $$
      begin
        if current_user <> 'zukumi_keeper' then
          return old;
        end if;
        if old.trashed_at is null then
          raise insufficient_privilege using message = 'Only boards in the trash can be deleted';
        end if;
        if exists (
          select from deletion_order
          where kind = 'board' and target = old.id and ordered_by is not null
        ) then
          return old;
        end if;
        if old.trashed_at > now() - (
          select make_interval(hours => 24 * trash_days)
          from organization where id = old.organization_id
        ) then
          raise insufficient_privilege using message = 'The time in the trash is not over';
        end if;
        return old;
      end $$
    `.execute(database);
    await sql`
      create trigger protect_board before delete on board
      for each row execute function protect_board()
    `.execute(database);
  },
};
