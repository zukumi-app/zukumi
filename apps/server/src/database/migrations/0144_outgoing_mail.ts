import { sql } from 'kysely';
import type { Migration } from 'kysely/migration';

const grants = [
  'select, insert, update, delete on outgoing_mail, sent_mail to zukumi_app',
  'select (id) on outgoing_mail to zukumi_keeper',
  'select (mail_id, sent_at), delete on sent_mail to zukumi_keeper',
];

export const outgoingMail: Migration = {
  up: async (database) => {
    // Neither address nor text. Whatever takes the notification away takes the mail with it.
    await sql`
      create table outgoing_mail (
        id uuid primary key,
        notification_id uuid not null unique references notification on delete cascade,
        created_at timestamptz not null,
        next_attempt_at timestamptz not null,
        attempts integer not null default 0
      )
    `.execute(database);
    await sql`create index outgoing_mail_due on outgoing_mail (next_attempt_at)`.execute(database);
    // Refers to neither mail nor board, so that withdrawing and inviting again does not reset the limits.
    // Without a time the place is only taken, as long as the mail is still waiting.
    await sql`
      create table sent_mail (
        mail_id uuid primary key,
        person_id uuid not null references account on delete cascade,
        board_id uuid not null,
        sent_at timestamptz
      )
    `.execute(database);
    await sql`create index sent_mail_by_person on sent_mail (person_id)`.execute(database);
    for (const grant of grants) await sql`grant ${sql.raw(grant)}`.execute(database);
  },
};
