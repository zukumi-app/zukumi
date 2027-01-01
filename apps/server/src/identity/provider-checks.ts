import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { AuditLog } from '../audit/audit-log.ts';
import type { Clock } from '../clock.ts';
import type { Database } from '../database/database.ts';
import { Deadlines, unhurriedMs, type DueTask } from '../deadlines/deadlines.ts';
import { describeError } from '../log.ts';
import { Metrics } from '../metrics/metrics.ts';
import { needsOf } from '../needs.ts';
import { CLOCK, DATABASE, OIDC } from '../tokens.ts';
import { admitAccount } from './admit-account.ts';
import type { OidcSettings } from './oidc-client.ts';
import { ProviderFailure } from './provider-failure.ts';
import { OidcIdentityProvider, type Renewal } from './oidc-identity.provider.ts';
import { ProviderGrants, type ProviderGrant } from './provider-grants.ts';
import { Sessions } from './sessions.ts';

/** After an outage many are due at once, and the provider has to cope with them. */
const mostAtOnce = 10;

interface ProviderChecksNeeds {
  readonly settings: OidcSettings | null;
  readonly database: Database;
  readonly clock: Clock;
  readonly deadlines: Pick<Deadlines, 'add'>;
  readonly grants: Pick<ProviderGrants, 'claim' | 'renew' | 'replaceSecret'>;
  readonly sessions: Pick<Sessions, 'endOf'>;
  readonly auditLog: AuditLog;
  readonly metrics: Pick<Metrics, 'providerChecks'>;
}

export const providerChecksNeeds = needsOf<ProviderChecksNeeds>('ProviderChecks', {
  settings: OIDC,
  database: DATABASE,
  clock: CLOCK,
  deadlines: Deadlines,
  grants: ProviderGrants,
  sessions: Sessions,
  auditLog: AuditLog,
  metrics: Metrics,
});

/**
 * Asks the provider every hour whether the people who are signed in still belong there. If it refuses
 * or its answer cannot be trusted, the session ends at once. If it does not answer or does not accept
 * the server, that says nothing about the person. Then the session goes on, but never beyond its own
 * end, which is less than a day after the last confirmation.
 */
@Injectable()
export class ProviderChecks implements DueTask, OnModuleInit {
  readonly name = 'check people with the provider';
  readonly everyMs = unhurriedMs;
  private readonly logger = new Logger(ProviderChecks.name);
  private readonly needs: ProviderChecksNeeds;
  private readonly provider: OidcIdentityProvider | null;
  private running = 0;

  constructor(@providerChecksNeeds.injected needs: ProviderChecksNeeds) {
    this.needs = needs;
    this.provider = needs.settings === null ? null : new OidcIdentityProvider(needs.settings);
  }

  onModuleInit(): void {
    if (this.provider !== null) this.needs.deadlines.add(this);
  }

  async claim(now: Date): Promise<(() => Promise<void>) | null> {
    const { provider } = this;
    if (provider === null || this.running >= mostAtOnce) return null;
    const grant = await this.needs.grants.claim(this.needs.database, now);
    if (grant === null) return null;
    this.running += 1;
    return async () => {
      try {
        await this.check(provider, grant);
      } finally {
        this.running -= 1;
      }
    };
  }

  private async check(provider: OidcIdentityProvider, grant: ProviderGrant): Promise<void> {
    let renewal: Renewal | null;
    try {
      renewal =
        grant.refreshToken === null
          ? null
          : await provider.renew(grant.refreshToken, grant.subject);
    } catch (error) {
      if (error instanceof ProviderFailure) {
        this.noteFailure(error);
        return;
      }
      this.logger.warn('answer of the identity provider not trusted', describeError(error));
      renewal = null;
    }
    if (renewal !== null && renewal.failure !== null) {
      const { database, grants } = this.needs;
      await grants.replaceSecret(database, grant.session, renewal.refreshToken);
      this.noteFailure(renewal.failure);
      return;
    }
    const isConfirmed =
      renewal !== null && isSamePerson(renewal, grant) && (await this.confirm(grant, renewal));
    if (!isConfirmed) await this.needs.sessions.endOf(grant.session);
    this.needs.metrics.providerChecks.add({ result: isConfirmed ? 'confirmed' : 'refused' });
  }

  /** The alarm goes by these numbers. */
  private noteFailure(failure: ProviderFailure): void {
    const isAway = failure.reason === 'away';
    this.needs.metrics.providerChecks.add({ result: isAway ? 'unanswered' : 'misconfigured' });
    const problem = isAway ? 'not available' : 'does not accept this server';
    this.logger.error(`identity provider ${problem}`, describeError(failure));
  }

  /** Tells whether the groups and the address still let the person in. */
  private confirm(
    { session }: ProviderGrant,
    { identity, refreshToken }: Renewal,
  ): Promise<boolean> {
    const { database, grants, auditLog, clock } = this.needs;
    return database.transaction().execute(async (transaction) => {
      // Locked first, as by every change of the administration. An account cannot disappear from here on.
      await transaction.selectFrom('organization').select('id').forNoKeyUpdate().execute();
      const kept = await transaction
        .selectFrom('provider_grant')
        .select('session_hash')
        .where('session_hash', '=', session)
        .forUpdate()
        .executeTakeFirst();
      // Signed out, blocked or deleted meanwhile. Going on would make a deleted account anew.
      if (kept === undefined) return false;
      const now = clock.now();
      if (!(await admitAccount(transaction, auditLog, identity, now))) return false;
      await grants.renew(transaction, session, refreshToken, now);
      return true;
    });
  }
}

function isSamePerson(
  { identity }: Renewal,
  { issuer, subject }: Pick<ProviderGrant, 'issuer' | 'subject'>,
): boolean {
  return identity === null || (identity.issuer === issuer && identity.subject === subject);
}
