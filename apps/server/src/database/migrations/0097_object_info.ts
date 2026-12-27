import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** One row for each object, never a history. People are accounts, so guests have no id in it. */
export const objectInfo: Migration = {
  up: async (database) => {
    await sql`
      alter table board add column records_changes boolean not null default false
    `.execute(database);
    await sql`
      create table object_info (
        board_id uuid not null references board on delete cascade,
        object_id uuid not null,
        created_at timestamptz,
        created_by uuid,
        changed_at timestamptz,
        changed_by uuid,
        is_sealed boolean not null default false,
        primary key (board_id, object_id),
        check (created_at is not null or created_by is null),
        check (changed_at is not null or changed_by is null),
        check (not is_sealed or (created_at is null and changed_at is null))
      )
    `.execute(database);
    await sql`
      grant select, insert, update, delete on object_info to zukumi_app
    `.execute(database);
    await sql`
      grant select (board_id, object_id), delete on object_info to zukumi_keeper
    `.execute(database);
  },
};
