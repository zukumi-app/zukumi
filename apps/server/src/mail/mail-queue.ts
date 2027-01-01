import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { sql } from 'kysely';
import type { Database } from '../database/database.ts';

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
export const longestWaitMs = 24 * hourMs;
/**
 * After each of the first attempts, from then on every hour. The first one has to be longer than an attempt
 * can take, so that no other instance begins meanwhile.
 */
export const pausesMs = [5 * minuteMs, 30 * minuteMs] as const;
const mailsPerHour = 10;

export interface WaitingMail {
  readonly id: Id;
  readonly notification: Id;
  readonly createdAt: Date;
  /** By the clock of the database, the only one that all instances share. */
  readonly takenAt: Date;
}

/** Whether a mail may go to a person now, has to wait for another one, or would be one too many. */
export type Turn = 'now' | 'later' | 'never';

const databaseTime = sql<Date>`now()`;
const after = (now: Date, milliseconds: number): Date => new Date(now.getTime() + milliseconds);

/** Has to run inside the transaction of what the mail tells about. */
export async function queueMail(transaction: Database, notification: Id): Promise<void> {
  await transaction
    .insertInto('outgoing_mail')
    .values({
      ...{ id: randomUUID(), notification_id: notification },
      ...{ created_at: databaseTime, next_attempt_at: databaseTime },
    })
    .execute();
}

/** The next mail that is due. Until the transaction ends, no other instance can take it. */
export async function takeDueMail(transaction: Database): Promise<WaitingMail | null> {
  const due = await transaction
    .selectFrom('outgoing_mail')
    .select(['id', 'notification_id as notification', 'created_at as createdAt', 'attempts'])
    .select(databaseTime.as('takenAt'))
    .where('next_attempt_at', '<=', databaseTime)
    .orderBy('next_attempt_at')
    .limit(1)
    .forUpdate()
    .skipLocked()
    .executeTakeFirst();
  if (due === undefined) return null;
  const { attempts, ...mail } = due;
  await transaction
    .updateTable('outgoing_mail')
    .set({
      attempts: attempts + 1,
      next_attempt_at: after(mail.takenAt, pausesMs[attempts] ?? hourMs),
    })
    .where('id', '=', mail.id)
    .execute();
  return mail;
}

interface Addressed {
  readonly id: Id;
  readonly person: Id;
  readonly board: Id;
}

/** Takes a place for the mail if there is one. Attempts for one person come one after the other. */
export async function takeTurn(
  transaction: Database,
  { id, person, board }: Addressed,
  now: Date,
): Promise<Turn> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`mail/${person}`}, 0))`.execute(
    transaction,
  );
  // A place with a time and without a waiting mail was sent, or is under way and was withdrawn meanwhile.
  const others = await transaction
    .selectFrom('sent_mail as sent')
    .leftJoin('outgoing_mail as waiting', 'waiting.id', 'sent.mail_id')
    .select(['sent.board_id as board', 'sent.sent_at as sentAt', 'waiting.id as waiting'])
    .where('sent.person_id', '=', person)
    .where('sent.mail_id', '<>', id)
    .where((where) =>
      where.or([
        where('sent.sent_at', '>', after(now, -longestWaitMs)),
        where('waiting.id', 'is not', null),
      ]),
    )
    .execute();
  const aboutBoard = others.filter((other) => other.board === board);
  if (aboutBoard.some(({ waiting }) => waiting === null)) return 'never';
  if (aboutBoard.length > 0) return 'later';
  const anHourAgo = after(now, -hourMs);
  const gone = others.filter(({ waiting }) => waiting === null);
  const open = others.length - gone.length;
  const sent = gone.filter(({ sentAt }) => sentAt !== null && sentAt > anHourAgo).length;
  if (sent >= mailsPerHour) return 'never';
  if (sent + open >= mailsPerHour) return 'later';
  await place(transaction, { id, person, board });
  return 'now';
}

/** Counts from now on for the limits, even if the mail was withdrawn while it was under way. */
export async function noteSent(database: Database, mail: Addressed): Promise<void> {
  await database.transaction().execute(async (transaction) => {
    await place(transaction, mail);
    await transaction.deleteFrom('outgoing_mail').where('id', '=', mail.id).execute();
  });
}

/** The attempt is over and counts as failed, so it does not count for the limits. */
export async function noteNotSent(database: Database, id: Id): Promise<void> {
  await database
    .updateTable('sent_mail')
    .set({ sent_at: null })
    .where('mail_id', '=', id)
    .execute();
}

/** The mail is not sent any more. Its place is free again unless an attempt may have got through. */
export async function dropMail(transaction: Database, id: Id): Promise<void> {
  await transaction.deleteFrom('outgoing_mail').where('id', '=', id).execute();
  await transaction
    .deleteFrom('sent_mail')
    .where('mail_id', '=', id)
    .where('sent_at', 'is', null)
    .execute();
}

/** What a person was told about this board is not true any more. */
export async function withdrawMails(transaction: Database, person: Id, board: Id): Promise<void> {
  await transaction
    .deleteFrom('outgoing_mail')
    .where('notification_id', 'in', (query) =>
      query
        .selectFrom('notification')
        .select('id')
        .where('person_id', '=', person)
        .where('board_id', '=', board),
    )
    .execute();
}

/** Without a mail server, nothing may be left that would go out much later. */
export async function dropAllMails(database: Database): Promise<void> {
  await database.deleteFrom('outgoing_mail').execute();
  await database.deleteFrom('sent_mail').where('sent_at', 'is', null).execute();
}

async function place(transaction: Database, { id, person, board }: Addressed): Promise<void> {
  const row = { person_id: person, board_id: board, sent_at: databaseTime };
  await transaction
    .insertInto('sent_mail')
    .values({ mail_id: id, ...row })
    .onConflict((conflict) => conflict.column('mail_id').doUpdateSet(row))
    .execute();
}
