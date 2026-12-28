import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Id, PersonRole } from '@zukumi/model';
import { AuditLog } from '../audit/audit-log.ts';
import { Bus } from '../bus/bus.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { CLOCK, DATABASE } from '../tokens.ts';
import { recordFailedSignIn } from './failed-sign-ins.ts';
import type { ExternalIdentity } from './identity-provider.ts';
import { accountRef, type NamedPerson } from './people.ts';
import { isAdministrator } from './roles.ts';
import { createToken, hashOf } from './token.ts';
import { Inject } from '../inject.ts';

export const sessionLifetimeSeconds = 12 * 60 * 60;
/** The session of a guest lasts as long as the link, but not if nobody uses it. */
const longestGuestAbsenceMs = 30 * 24 * 60 * 60 * 1000;
/** Exact enough for a limit of days, and most requests write nothing. */
const guestSeenIntervalMs = 60 * 60 * 1000;

export interface Session {
  /** Hash of the token. It identifies the session inside the server. */
  readonly hash: Buffer;
  /**
   * Marks what the person writes anonymously. It follows from the token and not from the stored hash,
   * otherwise the database would tell who has written what. It must never leave the memory.
   */
  readonly secret: Buffer;
  readonly person: NamedPerson;
  readonly role: PersonRole;
  readonly organization: Id;
  /** The only board of a guest without an account, `null` for everybody else. */
  readonly board: Id | null;
  readonly expiresAt: Date;
}

type Holder = Omit<Session, 'hash' | 'secret'>;

@Injectable()
export class Sessions {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly bus: Bus;
  private readonly auditLog: AuditLog;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(Bus) bus: Bus,
    @Inject(AuditLog) auditLog: AuditLog,
  ) {
    this.database = database;
    this.clock = clock;
    this.bus = bus;
    this.auditLog = auditLog;
  }

  /**
   * Returns the token for the browser, or `null` if nobody may sign in with this identity. An account
   * that does not exist takes the same steps as one that is blocked.
   */
  async start(identity: ExternalIdentity | null): Promise<string | null> {
    const now = this.clock.now();
    return this.database.transaction().execute(async (transaction) => {
      const account = await transaction
        .selectFrom('account')
        .select(['id', 'role', 'blocked_at as blockedAt'])
        // Nobody has an empty identity.
        .where('issuer', '=', identity?.issuer ?? '')
        .where('subject', '=', identity?.subject ?? '')
        // Whoever blocks the account waits, and then ends this session as well.
        .forShare()
        .executeTakeFirst();
      if (account?.blockedAt !== null) {
        await recordFailedSignIn(transaction, this.auditLog, { account: account?.id ?? null, now });
        return null;
      }
      if (isAdministrator(account.role)) {
        await this.auditLog.record(transaction, {
          actor: account.id,
          action: 'sign_in',
          target: { type: 'account', id: account.id },
        });
      }
      const expiresAt = new Date(now.getTime() + sessionLifetimeSeconds * 1000);
      return this.open(transaction, { account_id: account.id }, expiresAt);
    });
  }

  /** Belongs into the transaction that creates the guest. */
  startForGuest(transaction: Database, guest: Id, linkEndsAt: Date): Promise<string> {
    return this.open(transaction, { guest_id: guest }, linkEndsAt);
  }

  async resolve(token: string): Promise<Session | null> {
    const hash = hashOf(token);
    const holder = (await this.accountOf(hash)) ?? (await this.guestOf(hash));
    return holder === null ? null : { hash, secret: secretOf(token), ...holder };
  }

  /** The ones of the given sessions that are still valid. */
  async stillValid(hashes: readonly Buffer[]): Promise<Buffer[]> {
    if (hashes.length === 0) return [];
    const now = this.clock.now();
    const rows = await this.accountSessions(now)
      .select('session.token_hash')
      .where('session.token_hash', 'in', hashes)
      .unionAll(
        this.guestSessions(now)
          .select('session.token_hash')
          .where('session.token_hash', 'in', hashes),
      )
      .execute();
    return rows.map((row) => row.token_hash);
  }

  async end(token: string): Promise<void> {
    const ended = await this.database
      .deleteFrom('session')
      .where('token_hash', '=', hashOf(token))
      .returning(['account_id', 'guest_id'])
      .executeTakeFirst();
    const person = ended?.account_id ?? ended?.guest_id ?? null;
    if (person !== null) this.bus.tellSessions({ account: person });
  }

  async endAll(account: Id): Promise<void> {
    await this.database.deleteFrom('session').where('account_id', '=', account).execute();
    this.bus.tellSessions({ account });
  }

  private async open(
    database: Database,
    holder: { account_id: Id } | { guest_id: Id },
    expiresAt: Date,
  ): Promise<string> {
    const token = createToken();
    await database
      .insertInto('session')
      .values({
        token_hash: hashOf(token),
        ...holder,
        created_at: this.clock.now(),
        expires_at: expiresAt,
      })
      .execute();
    return token;
  }

  private accountSessions(now: Date) {
    return this.database
      .selectFrom('session')
      .innerJoin('account', 'account.id', 'session.account_id')
      .where('account.blocked_at', 'is', null)
      .where('session.expires_at', '>', now);
  }

  private guestSessions(now: Date) {
    return this.database
      .selectFrom('session')
      .innerJoin('guest', 'guest.id', 'session.guest_id')
      .innerJoin('share_link as link', 'link.id', 'guest.link_id')
      .innerJoin('board', 'board.id', 'link.board_id')
      .innerJoin('organization', 'organization.id', 'board.organization_id')
      .where('organization.allows_guests', '=', true)
      .where('guest.removed_at', 'is', null)
      .where('guest.seen_at', '>', new Date(now.getTime() - longestGuestAbsenceMs))
      .where('link.revoked_at', 'is', null)
      .where('link.expires_at', '>', now);
  }

  private async accountOf(hash: Buffer): Promise<Holder | null> {
    const row = await this.accountSessions(this.clock.now())
      .select([
        'account.id',
        'account.display_name as name',
        'account.color',
        'account.role',
        'account.organization_id as organization',
        'session.expires_at as expiresAt',
      ])
      .where('session.token_hash', '=', hash)
      .executeTakeFirst();
    if (row === undefined) return null;
    const { role, organization, expiresAt, ...account } = row;
    return { person: accountRef(account), role, organization, board: null, expiresAt };
  }

  private async guestOf(hash: Buffer): Promise<Holder | null> {
    const now = this.clock.now();
    const row = await this.guestSessions(now)
      .select([
        'guest.id',
        'guest.name',
        'guest.color',
        'guest.seen_at as seenAt',
        'link.expires_at as linkEndsAt',
        'board.id as board',
        'board.organization_id as organization',
      ])
      .where('session.token_hash', '=', hash)
      .executeTakeFirst();
    if (row === undefined) return null;
    const { id, name, color, seenAt, linkEndsAt, organization, board } = row;
    if (name === null) return null;
    if (now.getTime() - seenAt.getTime() > guestSeenIntervalMs) {
      await this.database.updateTable('guest').set({ seen_at: now }).where('id', '=', id).execute();
    }
    return {
      person: { id, name, color, label: 'guest' },
      role: 'link_guest',
      organization,
      board,
      expiresAt: linkEndsAt,
    };
  }
}

function secretOf(token: string): Buffer {
  return createHmac('sha256', token).update('zukumi hidden notes').digest();
}
