import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Contents that have left the document until somebody shows them again. */
export const withheld: Migration = {
  up: async (database) => {
    await sql`
      create table withheld_part (
        board_id uuid not null references board on delete cascade,
        id uuid not null,
        type text not null check (type in ('frame', 'object')),
        hidden_by uuid not null,
        seq bigint not null,
        detached jsonb not null,
        secret_pictures uuid[] not null,
        primary key (board_id, id)
      )
    `.execute(database);
    await sql`grant select, insert, delete on withheld_part to zukumi_app`.execute(database);

    await sql`
      create table withheld_object (
        board_id uuid not null,
        object_id uuid not null,
        part_id uuid not null,
        object jsonb not null,
        primary key (board_id, object_id),
        foreign key (board_id, part_id) references withheld_part on delete cascade
      )
    `.execute(database);
    await sql`
      create index withheld_object_by_part on withheld_object (board_id, part_id)
    `.execute(database);
    await sql`grant select, insert, delete on withheld_object to zukumi_app`.execute(database);

    await sql`
      create table withheld_text (
        board_id uuid not null,
        object_id uuid not null,
        field text not null,
        text jsonb not null,
        removed_at timestamptz not null,
        primary key (board_id, object_id, field),
        foreign key (board_id, object_id) references withheld_object on delete cascade
      )
    `.execute(database);
    await sql`create index withheld_text_by_time on withheld_text (removed_at)`.execute(database);
    await sql`grant select, insert, delete on withheld_text to zukumi_app`.execute(database);
    await sql`grant delete on removed_text to zukumi_app`.execute(database);
  },
};
