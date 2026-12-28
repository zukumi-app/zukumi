import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** The keeper deletes by period and never needs to know what somebody has written. */
const grants = [
  'select, insert, update (resolved_at, version) on comment_thread to zukumi_app',
  'select, insert, update (body, edited_at, deleted_at, deleted_by) on comment to zukumi_app',
  'select, insert, update (read_until) on comment_read to zukumi_app',
  'select, insert, update (read_at) on notification to zukumi_app',
  'select (id, board_id, object_id), delete on comment_thread to zukumi_keeper',
  'select (id, thread_id, deleted_at), delete on comment to zukumi_keeper',
  'select (id, created_at), delete on notification to zukumi_keeper',
];

/** People are accounts or guests, so their columns refer to no table. */
export const talk: Migration = {
  up: async (database) => {
    await sql`
      alter table board add column talk_version integer not null default 0
    `.execute(database);
    await createComments(database);
    await createNotifications(database);
    for (const grant of grants) await sql`grant ${sql.raw(grant)}`.execute(database);
  },
};

async function createComments(database: Kysely<unknown>): Promise<void> {
  // The object may be deleted and come back, so its column refers to nothing either.
  await sql`
    create table comment_thread (
      id uuid primary key,
      board_id uuid not null references board on delete cascade,
      object_id uuid,
      place jsonb,
      created_at timestamptz not null,
      resolved_at timestamptz,
      version integer not null,
      check ((object_id is null) <> (place is null))
    )
  `.execute(database);
  await sql`create index comment_thread_by_board on comment_thread (board_id)`.execute(database);

  await sql`
    create table comment (
      id uuid primary key,
      thread_id uuid not null references comment_thread on delete cascade,
      author_id uuid not null,
      body jsonb not null,
      created_at timestamptz not null,
      edited_at timestamptz,
      deleted_at timestamptz,
      deleted_by uuid,
      check ((deleted_at is null) = (deleted_by is null))
    )
  `.execute(database);
  await sql`create index comment_by_thread on comment (thread_id)`.execute(database);
  await sql`
    create index comment_deleted on comment (deleted_at) where deleted_at is not null
  `.execute(database);

  await sql`
    create table comment_read (
      person_id uuid not null,
      thread_id uuid not null references comment_thread on delete cascade,
      read_until timestamptz not null,
      primary key (person_id, thread_id)
    )
  `.execute(database);
  await sql`create index comment_read_by_thread on comment_read (thread_id)`.execute(database);
}

async function createNotifications(database: Kysely<unknown>): Promise<void> {
  await sql`
    create table notification (
      id uuid primary key,
      person_id uuid not null,
      kind text not null,
      board_id uuid not null references board on delete cascade,
      object_id uuid,
      thread_id uuid references comment_thread on delete cascade,
      comment_id uuid references comment on delete cascade,
      actor_id uuid,
      created_at timestamptz not null,
      read_at timestamptz
    )
  `.execute(database);
  await sql`
    create index notification_by_person on notification (person_id, created_at desc, id)
  `.execute(database);
  await sql`create index notification_by_age on notification (created_at)`.execute(database);
  await sql`create index notification_by_board on notification (board_id)`.execute(database);
  await sql`create index notification_by_thread on notification (thread_id)`.execute(database);
  await sql`create index notification_by_comment on notification (comment_id)`.execute(database);
}
