import type { IncomingHttpHeaders } from 'node:http';
import { Injectable } from '@nestjs/common';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { CLOCK, DATABASE, SIGN_IN_COOKIE } from '../tokens.ts';
import type { SignInChecks } from './oidc-client.ts';
import type { SessionCookie } from './session-cookie.ts';
import { createToken, hashOf } from './token.ts';
import { Inject } from '../inject.ts';

/** Long enough to find a second factor. */
const attemptSeconds = 10 * 60;

export interface SignInAttempt {
  readonly checks: SignInChecks;
  readonly returnTo: string;
}

export function newChecks(): SignInChecks {
  return { state: createToken(), nonce: createToken(), codeVerifier: createToken() };
}

/**
 * People who are at the provider. The browser holds a secret, the database only its hash. Several tabs
 * of a browser share the secret, and each has an attempt of its own.
 */
@Injectable()
export class SignInAttempts {
  private readonly database: Database;
  private readonly clock: Clock;
  private readonly cookie: SessionCookie;

  constructor(
    @Inject(DATABASE) database: Database,
    @Inject(CLOCK) clock: Clock,
    @Inject(SIGN_IN_COOKIE) cookie: SessionCookie,
  ) {
    this.database = database;
    this.clock = clock;
    this.cookie = cookie;
  }

  /**
   * Returns the cookie that ties the attempt to the browser. Anybody can begin, so what has ended goes at
   * once instead of waiting for the daily deletion.
   */
  async keep(headers: IncomingHttpHeaders, { checks, returnTo }: SignInAttempt): Promise<string> {
    // Another tab may be on its way as well.
    const browser = this.cookie.read(headers) ?? createToken();
    const now = this.clock.now();
    await this.database.deleteFrom('sign_in_attempt').where('expires_at', '<=', now).execute();
    await this.database
      .insertInto('sign_in_attempt')
      .values({
        state: checks.state,
        browser_hash: hashOf(browser),
        nonce: checks.nonce,
        code_verifier: checks.codeVerifier,
        return_to: returnTo,
        expires_at: new Date(now.getTime() + attemptSeconds * 1000),
      })
      .execute();
    return this.cookie.write(browser, attemptSeconds);
  }

  /** Works once, also if two requests come at the same time. */
  async take(headers: IncomingHttpHeaders, state: string | null): Promise<SignInAttempt | null> {
    const browser = this.cookie.read(headers);
    if (browser === null || state === null) return null;
    const row = await this.database
      .deleteFrom('sign_in_attempt')
      .where('state', '=', state)
      .where('browser_hash', '=', hashOf(browser))
      .returning(['nonce', 'code_verifier', 'return_to', 'expires_at'])
      .executeTakeFirst();
    if (row === undefined || row.expires_at <= this.clock.now()) return null;
    const { nonce, code_verifier: codeVerifier, return_to: returnTo } = row;
    return { checks: { state, nonce, codeVerifier }, returnTo };
  }
}
