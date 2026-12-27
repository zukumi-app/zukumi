import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

export const boardText: Migration = {
  up: async (database) => {
    await sql`create extension if not exists pg_trgm`.execute(database);
    // A copy of names, contents and comments, only for the search. It follows the comments by itself.
    await sql`
      create table board_text (
        board_id uuid not null references board on delete cascade,
        source text not null check (source in ('name', 'object', 'comment')),
        source_id uuid not null,
        object_id uuid,
        comment_id uuid
          generated always as (case when source = 'comment' then source_id end) stored
          references comment on delete cascade,
        text text not null,
        folded text not null,
        primary key (board_id, source, source_id)
      )
    `.execute(database);
    await sql`
      create index board_text_by_content on board_text using gin (folded gin_trgm_ops)
    `.execute(database);
    await sql`create index board_text_by_comment on board_text (comment_id)`.execute(database);

    // Only grows while somebody writes, so nobody has to wait until the texts are written.
    await sql`
      create table board_text_outdated (
        board_id uuid not null references board on delete cascade,
        object_id uuid not null,
        seq bigint not null,
        primary key (board_id, object_id, seq)
      )
    `.execute(database);
    await sql`alter table board_snapshot add column indexed_seq bigint`.execute(database);

    await sql`
      grant select, insert, update, delete on board_text to zukumi_app
    `.execute(database);
    await sql`
      grant select, insert, delete on board_text_outdated to zukumi_app
    `.execute(database);
    await sql`
      grant select (board_id, object_id), delete on board_text to zukumi_keeper
    `.execute(database);
  },
};
