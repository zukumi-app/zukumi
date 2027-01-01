import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import { completePreferences } from '@zukumi/model/service';
import { BoardAccess } from '../access/board-access.ts';
import type { Clock } from '../clock.ts';
import type { MailConfiguration } from '../config.ts';
import type { Database } from '../database/database.ts';
import { Deadlines, unhurriedMs, type DueTask } from '../deadlines/deadlines.ts';
import { Metrics } from '../metrics/metrics.ts';
import { needsOf } from '../needs.ts';
import { CLOCK, DATABASE, MAIL, PUBLIC_ORIGIN } from '../tokens.ts';
import { MailError } from './mail-error.ts';
import {
  dropAllMails,
  dropMail,
  longestWaitMs,
  noteNotSent,
  noteSent,
  queueMail,
  takeDueMail,
  takeTurn,
  type WaitingMail,
} from './mail-queue.ts';
import { invitationWords, type MailWords } from './mail-texts.ts';
import { isMailAddress } from './message.ts';
import { sendMail } from './smtp-client.ts';

const mostAtOnce = 2;
/** When nothing gets through, trying each mail would help nobody and could lock the name at the server. */
const pauseMs = 5 * 60_000;
/** Afterwards the address may belong to somebody else. */
const confirmedForMs = 90 * 24 * 60 * 60 * 1000;

interface Letter extends MailWords {
  readonly id: Id;
  readonly person: Id;
  readonly email: string;
  readonly board: Id;
}

interface OutgoingMailsNeeds {
  readonly database: Database;
  readonly clock: Clock;
  readonly mail: MailConfiguration | null;
  readonly origin: URL;
  readonly access: BoardAccess;
  readonly deadlines: Deadlines;
  readonly metrics: Metrics;
}
export const outgoingMailsNeeds = needsOf<OutgoingMailsNeeds>('OutgoingMails', {
  database: DATABASE,
  clock: CLOCK,
  mail: MAIL,
  origin: PUBLIC_ORIGIN,
  access: BoardAccess,
  deadlines: Deadlines,
  metrics: Metrics,
});

/** Tells people about invitations by mail as well. Nobody waits for the mail server. */
@Injectable()
export class OutgoingMails implements DueTask, OnModuleInit {
  readonly name = 'send mail';
  readonly everyMs = unhurriedMs;
  private readonly logger = new Logger(OutgoingMails.name);
  private readonly ending = new AbortController();
  private underWay = 0;
  private pausedUntil = new Date(0);
  private isLeftoverGone = false;

  private readonly database: Database;
  private readonly clock: Clock;
  private readonly mail: MailConfiguration | null;
  private readonly origin: URL;
  private readonly access: BoardAccess;
  private readonly deadlines: Deadlines;
  private readonly metrics: Metrics;

  constructor(
    @outgoingMailsNeeds.injected
    { database, clock, mail, origin, access, deadlines, metrics }: OutgoingMailsNeeds,
  ) {
    this.database = database;
    this.clock = clock;
    this.mail = mail;
    this.origin = origin;
    this.access = access;
    this.deadlines = deadlines;
    this.metrics = metrics;
  }

  onModuleInit(): void {
    this.deadlines.add(this);
  }

  /** Has to run inside the transaction that makes the notification. */
  async add(transaction: Database, notification: Id): Promise<void> {
    if (this.mail !== null) await queueMail(transaction, notification);
  }

  async claim(now: Date): Promise<(() => Promise<void>) | null> {
    const { mail } = this;
    if (mail === null) return this.dropLeftover();
    if (this.underWay >= mostAtOnce || now < this.pausedUntil) return null;
    const taken = await this.database.transaction().execute(async (transaction) => {
      const due = await takeDueMail(transaction);
      return due === null ? null : { letter: await this.prepare(transaction, due, now) };
    });
    if (taken === null) return null;
    const { letter } = taken;
    return letter === null ? () => Promise.resolve() : () => this.send(mail, letter);
  }

  /** What was waiting when the operator switched mail off. */
  private async dropLeftover(): Promise<null> {
    if (!this.isLeftoverGone) await dropAllMails(this.database);
    this.isLeftoverGone = true;
    return null;
  }

  /** The next start tries again. */
  stop(): void {
    this.ending.abort();
  }

  /** `null` if the mail is not needed any more or has to wait. */
  private async prepare(
    transaction: Database,
    due: WaitingMail,
    now: Date,
  ): Promise<Letter | null> {
    const { id, createdAt, takenAt } = due;
    if (takenAt.getTime() - createdAt.getTime() >= longestWaitMs) {
      await dropMail(transaction, id);
      this.metrics.mails.add({ result: 'given_up' });
      this.logger.warn('mail given up', { mail: id });
      return null;
    }
    const letter = await this.write(transaction, due, now);
    const turn = letter === null ? 'never' : await takeTurn(transaction, letter, takenAt);
    if (turn === 'now') return letter;
    if (turn === 'never') {
      await dropMail(transaction, id);
      this.metrics.mails.add({ result: 'not_needed' });
    }
    return null;
  }

  /** Reads everything anew, because much can have changed since the invitation. */
  private async write(
    transaction: Database,
    { id, notification }: WaitingMail,
    now: Date,
  ): Promise<Letter | null> {
    const row = await transaction
      .selectFrom('notification')
      .innerJoin('account', 'account.id', 'notification.person_id')
      .innerJoin('account as actor', 'actor.id', 'notification.actor_id')
      .innerJoin('organization', 'organization.id', 'account.organization_id')
      .leftJoin('preference', 'preference.account_id', 'account.id')
      .select([
        'account.id as person',
        'account.email',
        'actor.display_name as name',
        'notification.board_id as board',
        'organization.default_language as defaultLanguage',
        'preference.data as preferences',
      ])
      .where('notification.id', '=', notification)
      .where('notification.read_at', 'is', null)
      .where('account.blocked_at', 'is', null)
      .where('actor.blocked_at', 'is', null)
      .where('account.email_confirmed_at', '>', new Date(now.getTime() - confirmedForMs))
      .executeTakeFirst();
    if (row === undefined) return null;
    const { person, email, name, board, preferences, defaultLanguage } = row;
    if (email === null || !isMailAddress(email)) return null;
    if (!completePreferences(preferences ?? {}).notifications.invited) return null;
    const { lasting } = await this.access.rightOf(board, person, transaction);
    if (lasting === 'none') return null;
    const words = invitationWords(preferences?.language ?? defaultLanguage, {
      name,
      board: new URL(`/boards/${board}`, this.origin),
    });
    return { id, person, email, board, ...words };
  }

  private async send({ server, from }: MailConfiguration, letter: Letter): Promise<void> {
    const { id, email, subject, text } = letter;
    const writtenAt = this.clock.now();
    this.underWay += 1;
    try {
      await sendMail(server, { id, from, to: email, subject, text, writtenAt }, this.ending.signal);
      await noteSent(this.database, letter);
      this.metrics.mails.add({ result: 'sent' });
    } catch (error) {
      if (!(error instanceof MailError)) throw error;
      if (!this.ending.signal.aborted) await this.noteFailure(id, error);
    } finally {
      this.underWay -= 1;
    }
  }

  private async noteFailure(id: Id, error: MailError): Promise<void> {
    const { step, code, reason, isFinal, isAboutServer } = error;
    this.logger.warn('mail not sent', { mail: id, step, code, reason, isFinal });
    this.metrics.mails.add({ result: isFinal ? 'refused' : 'failed' });
    if (isAboutServer) this.pausedUntil = new Date(this.clock.now().getTime() + pauseMs);
    await this.database.transaction().execute(async (transaction) => {
      await noteNotSent(transaction, id);
      if (isFinal) await dropMail(transaction, id);
    });
  }
}
