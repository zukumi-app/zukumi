import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Lets the keeper take back what it has ordered itself, but nothing a person has ordered or that is done. */
export const earlyOrders: Migration = {
  up: async (database) => {
    await sql`grant delete on deletion_order to zukumi_keeper`.execute(database);
    await sql`
      create function protect_order() returns trigger language plpgsql as $$
      begin
        if current_user = 'zukumi_keeper' and (
          old.kind <> 'board' or old.ordered_by is not null or old.finished_at is not null
        ) then
          raise insufficient_privilege using message = 'Only an open order of its own can be taken back';
        end if;
        return old;
      end $$
    `.execute(database);
    await sql`
      create trigger protect_order before delete on deletion_order
      for each row execute function protect_order()
    `.execute(database);
  },
};
