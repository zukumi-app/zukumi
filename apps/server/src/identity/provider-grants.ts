import { Injectable } from '@nestjs/common';
import type { Id } from '@zukumi/model';
import { sql, type RawBuilder } from 'kysely';
import { z } from 'zod';
import type { Database, DatabaseTransaction } from '../database/database.ts';
import { Inject } from '../inject.ts';
import { SETTINGS_KEY } from '../tokens.ts';
import { openSealed, sealText } from './seal.ts';

/** How often the provider has to confirm somebody who is signed in. */
export const checkEveryMs = 60 * 60 * 1000;
/** Applies as well if the server ends in the middle of a check. */
const retryAfterMs = 5 * 60 * 1000;

export interface ProviderGrant {
  /** Hash of the session it belongs to. */
  readonly session: Buffer;
  readonly account: Id;
  readonly issuer: string;
  readonly subject: string;
  /** `null` if the key has changed since. */
  readonly refreshToken: string | null;
}

/** Secrets for asking the provider again, readable only with the key of the server. */
@Injectable()
export class ProviderGrants {
  private readonly key: Buffer;

  constructor(@Inject(SETTINGS_KEY) key: Buffer) {
    this.key = key;
  }

  async keep(
    transaction: DatabaseTransaction,
    session: Buffer,
    refreshToken: string,
    now: Date,
  ): Promise<void> {
    await transaction
      .insertInto('provider_grant')
      .values({ session_hash: session, ...this.rowOf(session, refreshToken, now) })
      .execute();
  }

  async renew(
    transaction: DatabaseTransaction,
    session: Buffer,
    refreshToken: string,
    now: Date,
  ): Promise<void> {
    await transaction
      .updateTable('provider_grant')
      .set(this.rowOf(session, refreshToken, now))
      .where('session_hash', '=', session)
      .execute();
  }

  /** Without a confirmation, so the next check stays due when it is. */
  async replaceSecret(database: Database, session: Buffer, refreshToken: string): Promise<void> {
    await database
      .updateTable('provider_grant')
      .set({ sealed_token: this.seal(session, refreshToken) })
      .where('session_hash', '=', session)
      .execute();
  }

  /** The next one that is due, for this instance alone. Comes back later unless it is renewed. */
  async claim(database: Database, now: Date): Promise<ProviderGrant | null> {
    const row = await database
      .updateTable('provider_grant')
      .from('session')
      .innerJoin('account', 'account.id', 'session.account_id')
      .set({ next_check_at: plannedAt(new Date(now.getTime() + retryAfterMs)) })
      .whereRef('session.token_hash', '=', 'provider_grant.session_hash')
      .where('provider_grant.session_hash', '=', (due) =>
        due
          .selectFrom('provider_grant as grant')
          .innerJoin('session as holder', 'holder.token_hash', 'grant.session_hash')
          .select('grant.session_hash')
          .where('grant.next_check_at', '<=', now)
          .where('holder.expires_at', '>', now)
          .orderBy('grant.next_check_at')
          .limit(1)
          .forUpdate('grant')
          .skipLocked(),
      )
      .returning([
        'provider_grant.session_hash as session',
        'provider_grant.sealed_token as sealed',
        'account.id as account',
        'account.issuer',
        'account.subject',
      ])
      .executeTakeFirst();
    if (row === undefined) return null;
    const { sealed, ...grant } = row;
    return { ...grant, refreshToken: this.open(grant.session, sealed) };
  }

  private rowOf(
    session: Buffer,
    refreshToken: string,
    now: Date,
  ): { sealed_token: Buffer; next_check_at: RawBuilder<Date> } {
    return {
      sealed_token: this.seal(session, refreshToken),
      next_check_at: sql<Date>`(
        select ${plannedAt(new Date(now.getTime() + checkEveryMs))}
        from session where token_hash = ${session}
      )`,
    };
  }

  private seal(session: Buffer, refreshToken: string): Buffer {
    return sealText(this.key, ownerOf(session), JSON.stringify(refreshToken));
  }

  private open(session: Buffer, sealed: Buffer): string | null {
    const text = openSealed(this.key, ownerOf(session), sealed);
    return text === null ? null : z.string().parse(JSON.parse(text));
  }
}

/**
 * Never, if the session has ended by then. It stays for up to a day, and every search for the next check
 * would come across it.
 */
function plannedAt(time: Date): RawBuilder<Date> {
  return sql<Date>`
    case when session.expires_at > ${time} then ${time}::timestamptz else 'infinity' end
  `;
}

function ownerOf(session: Buffer): string {
  return `provider grant ${session.toString('hex')}`;
}
