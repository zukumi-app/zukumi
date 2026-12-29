import { randomBytes, randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { beforeEach, expect, it, vi } from 'vitest';
import { FakeProvider } from '../../test/support/fake-provider.ts';
import { AuditLog } from '../audit/audit-log.ts';
import { connect } from '../database/database.ts';
import type { Deadlines } from '../deadlines/deadlines.ts';
import { Metrics } from '../metrics/metrics.ts';
import { usualClaims } from './claim-names.ts';
import { ProviderChecks } from './provider-checks.ts';
import type { ProviderGrant, ProviderGrants } from './provider-grants.ts';

const now = new Date('2026-12-28T10:00:00.000Z');
const clock = { now: () => now };
/** Of somebody else than the provider answers for. */
const grant: ProviderGrant = {
  session: randomBytes(32),
  account: randomUUID(),
  issuer: 'https://id.example.org',
  subject: 'jonas',
  refreshToken: 'secret',
};
const claim = vi.fn<ProviderGrants['claim']>();
const endOf = vi.fn(() => Promise.resolve());
const replaceSecret = vi.fn(() => Promise.resolve());
const add = vi.fn<Deadlines['add']>();
let provider: FakeProvider;
let metrics: Metrics;

function checksWith(
  settings: 'provider' | 'demo' = 'provider',
  admittedGroup: string | null = null,
): ProviderChecks {
  return new ProviderChecks({
    settings:
      settings === 'demo'
        ? null
        : { client: provider, admittedGroup, adminGroup: null, claims: usualClaims, picture: null },
    // Nobody listens there, so whatever wants to write would fail.
    database: connect('postgres://127.0.0.1:1/none'),
    clock,
    deadlines: { add },
    grants: { claim, replaceSecret, renew: () => Promise.reject(new Error('nothing to renew')) },
    sessions: { endOf },
    auditLog: new AuditLog(clock),
    metrics,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  Logger.overrideLogger(false);
  provider = new FakeProvider();
  metrics = new Metrics();
  claim.mockResolvedValue(grant);
});

async function check(): Promise<void> {
  const work = await checksWith().claim(now);
  await work?.();
}

it('VWC-08 AK2: with the provider refusing should end exactly this session', async () => {
  provider.isRefusing = true;

  await check();

  expect(endOf.mock.calls).toEqual([[grant.session]]);
  expect(metrics.render()).toContain('zukumi_provider_checks_total{result="refused"} 1');
});

it('VWC-08 AK2: with the provider away should keep the session and count it for the alarm', async () => {
  provider.isBroken = true;

  await check();

  expect(endOf).not.toHaveBeenCalled();
  expect(metrics.render()).toContain('zukumi_provider_checks_total{result="unanswered"} 1');
});

it('VWC-08 AK2: with an answer that cannot be trusted should end the session', async () => {
  vi.spyOn(provider, 'renew').mockRejectedValue(new Error('wrong signature'));

  await check();

  expect(endOf.mock.calls).toEqual([[grant.session]]);
  expect(metrics.render()).toContain('zukumi_provider_checks_total{result="refused"} 1');
});

it('VWC-08 AK2: with the server not accepted should keep the session and count it for the alarm', async () => {
  provider.isMisconfigured = true;

  await check();

  expect(endOf).not.toHaveBeenCalled();
  expect(metrics.render()).toContain('zukumi_provider_checks_total{result="misconfigured"} 1');
});

it('VWC-08 AK2: with nobody answering about the person should keep the session and the new secret', async () => {
  provider.leavesOutClaims = true;
  provider.isSilentAboutPeople = true;
  const checks = checksWith('provider', 'boards');

  await (
    await checks.claim(now)
  )?.();

  expect(endOf).not.toHaveBeenCalled();
  expect(replaceSecret).toHaveBeenCalledWith(expect.anything(), grant.session, 'secret 1');
  expect(metrics.render()).toContain('zukumi_provider_checks_total{result="unanswered"} 1');
});

it('VWC-08 AK2: with an answer about somebody else should end the session', async () => {
  await check();

  expect(endOf).toHaveBeenCalledWith(grant.session);
});

it('VWC-08 AK2: with a secret that cannot be read any more should end the session unasked', async () => {
  claim.mockResolvedValue({ ...grant, refreshToken: null });

  await check();

  expect(provider.renewals).toEqual([]);
  expect(endOf).toHaveBeenCalledWith(grant.session);
});

it('VWC-08 AK2: with many due at once should ask about ten at a time', async () => {
  const checks = checksWith();
  const works = await Promise.all(Array.from({ length: 10 }, () => checks.claim(now)));

  const eleventh = await checks.claim(now);
  await works[0]?.();

  expect(eleventh).toBeNull();
  expect(await checks.claim(now)).not.toBeNull();
});

it.each([
  ['a provider', 'provider', 1],
  ['demo people', 'demo', 0],
] as const)('VWC-08 AK2: with %s should look for due checks or not', (_case, settings, times) => {
  checksWith(settings).onModuleInit();

  expect(add).toHaveBeenCalledTimes(times);
});
