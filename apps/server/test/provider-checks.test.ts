import { accountPageSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { migrations } from '../src/database/migrations.ts';
import { migrate } from '../src/database/migrator.ts';
import { usualClaims } from '../src/identity/claim-names.ts';
import { prepareOrganization } from '../src/identity/prepare-organization.ts';
import { createDatabase } from './database.ts';
import { Client } from './support/client.ts';
import { claimsOf, FakeProvider } from './support/fake-provider.ts';
import { startServer, type TestServer } from './support/server.ts';

const hourMs = 60 * 60_000;
const jonas = { ...claimsOf('jonas', 'Jonas Perlich'), groups: ['boards'] };

let server: TestServer;
let database: Database;
let provider: FakeProvider;

beforeEach(async () => {
  const databaseUrl = await createDatabase();
  database = connect(databaseUrl);
  await migrate(database, migrations);
  await prepareOrganization(database, null);
  provider = new FakeProvider();
  provider.claims = jonas;
  server = await startServer({
    databaseUrl,
    oidc: {
      client: provider,
      admittedGroup: 'boards',
      adminGroup: 'admins',
      claims: usualClaims,
      picture: null,
    },
  });
});

afterEach(async () => {
  await server.close();
  await database.destroy();
});

const pairOf = (cookie = ''): string => cookie.split(';', 1)[0] ?? '';

async function signIn(): Promise<Client> {
  const start = await fetch(new URL('/auth/oidc/start', server.url), { redirect: 'manual' });
  const state = new URL(start.headers.get('location') ?? '').searchParams.get('state') ?? '';
  const back = await fetch(new URL(`/auth/oidc/callback?code=code&state=${state}`, server.url), {
    redirect: 'manual',
    headers: { cookie: pairOf(start.headers.getSetCookie()[0]) },
  });
  const client = new Client(server.url);
  client.cookie = pairOf(back.headers.getSetCookie()[0]);
  return client;
}

const statusOf = async (client: Client): Promise<number> =>
  (await client.request('GET', '/api/me')).status;

async function nextCheck(): Promise<number> {
  const { next } = await database
    .selectFrom('provider_grant')
    .select('next_check_at as next')
    .executeTakeFirstOrThrow();
  return next.getTime();
}

async function isAnyPlanned(): Promise<boolean> {
  const { rows } = await sql`
    select from provider_grant where next_check_at < 'infinity'
  `.execute(database);
  return rows.length > 0;
}

function account(): Promise<{ name: string; role: string }> {
  return database
    .selectFrom('account')
    .select(['display_name as name', 'role'])
    .executeTakeFirstOrThrow();
}

it('VWC-08 AK2: with an hour gone by should ask, renew the secret and keep the session', async () => {
  const client = await signIn();
  provider.claims = { ...jonas, name: 'Jonas Sandhoff' };

  server.advanceTime(hourMs);
  await expect.poll(account).toEqual({ name: 'Jonas Sandhoff', role: 'member' });
  server.advanceTime(hourMs);
  await expect.poll(() => provider.renewals.length).toBe(2);

  expect(new Set(provider.renewals).size).toBe(2);
  expect(await statusOf(client)).toBe(200);
});

it('VWC-08 AK1: with the person newly in the group that administers should wait for the next sign-in', async () => {
  await signIn();
  provider.claims = { ...jonas, name: 'Jonas Sandhoff', groups: ['boards', 'admins'] };

  server.advanceTime(hourMs);

  await expect.poll(account).toEqual({ name: 'Jonas Sandhoff', role: 'member' });
});

it('VWC-08 AK3: with the address of the first owner only in a renewal should make nobody the owner', async () => {
  await signIn();
  await database.updateTable('organization').set({ first_owner_email: jonas.email }).execute();
  provider.claims = { ...jonas, name: 'Jonas Sandhoff' };

  server.advanceTime(hourMs);

  await expect.poll(account).toEqual({ name: 'Jonas Sandhoff', role: 'member' });
});

it('VWC-08 AK1: with an administrator taken out of that group should take the role at once', async () => {
  provider.claims = { ...jonas, groups: ['boards', 'admins'] };
  await signIn();
  const before = await account();
  provider.claims = jonas;

  server.advanceTime(hourMs);

  await expect.poll(account).toEqual({ name: 'Jonas Perlich', role: 'member' });
  expect(before.role).toBe('admin');
});

it('VWC-08 AK2: with an answer that leaves out the groups should keep the session and the role', async () => {
  provider.claims = { ...jonas, groups: ['admins'] };
  const client = await signIn();
  provider.claims = claimsOf('jonas', 'Jonas Sandhoff');

  server.advanceTime(hourMs);

  await expect.poll(account).toEqual({ name: 'Jonas Sandhoff', role: 'admin' });
  expect(await statusOf(client)).toBe(200);
});

it('VWC-08 AK2: with less than an hour gone by should not ask', async () => {
  await signIn();

  server.advanceTime(hourMs - 60_000);

  const due = await database
    .selectFrom('provider_grant')
    .select('session_hash')
    .where('next_check_at', '<=', new Date(Date.now() + hourMs - 60_000))
    .execute();
  expect(due).toEqual([]);
  expect(provider.renewals).toEqual([]);
});

it('VWC-08 AK2: with the provider refusing should end the session at once', async () => {
  const client = await signIn();
  provider.isRefusing = true;

  server.advanceTime(hourMs);

  await expect.poll(() => statusOf(client)).toBe(401);
  expect(await database.selectFrom('provider_grant').selectAll().execute()).toEqual([]);
});

it('VWC-08 AK2: with the person taken out of the group should end the session at once', async () => {
  const client = await signIn();
  provider.claims = { ...jonas, groups: [] };

  server.advanceTime(hourMs);

  await expect.poll(() => statusOf(client)).toBe(401);
});

it('VWC-08 AK2: with the provider away should keep the session and ask again after five minutes', async () => {
  const client = await signIn();
  provider.isBroken = true;

  server.advanceTime(hourMs);
  await expect.poll(() => provider.renewals.length).toBe(1);
  server.advanceTime(5 * 60_000);
  await expect.poll(() => provider.renewals.length).toBe(2);

  expect(await statusOf(client)).toBe(200);
});

it('VWC-08 AK2: with nobody answering about the groups should keep the session and ask again with the new secret', async () => {
  const client = await signIn();
  provider.leavesOutClaims = true;
  provider.isSilentAboutPeople = true;

  server.advanceTime(hourMs);
  await expect.poll(() => provider.renewals.length).toBe(1);
  server.advanceTime(5 * 60_000);
  await expect.poll(() => provider.renewals.length).toBe(2);

  expect(new Set(provider.renewals).size).toBe(2);
  expect(await statusOf(client)).toBe(200);
});

it('VWC-08 AK2: with no ID token and the person taken out of the group should end the session', async () => {
  const client = await signIn();
  provider.leavesOutClaims = true;
  server.advanceTime(hourMs);
  await expect.poll(() => provider.renewals.length).toBe(1);
  const before = await statusOf(client);
  provider.claims = { ...jonas, groups: [] };

  server.advanceTime(hourMs);

  await expect.poll(() => statusOf(client)).toBe(401);
  expect(before).toBe(200);
});

it('VWC-08 AK2: with an answer that leaves out the name and the address should keep both', async () => {
  await signIn();
  provider.claims = { sub: 'jonas', groups: ['boards'] };

  server.advanceTime(hourMs);

  await expect.poll(nextCheck).toBeGreaterThan(Date.now() + hourMs + 60_000);
  const kept = await database
    .selectFrom('account')
    .select(['display_name as name', 'email'])
    .execute();
  expect(kept).toEqual([{ name: 'Jonas Perlich', email: 'jonas@example.org' }]);
});

it.each(['isBroken', 'isMisconfigured'] as const)(
  'VWC-08 AK2: with no word about the person because the provider %s should end the session at its own end',
  async (trouble) => {
    const client = await signIn();
    provider[trouble] = true;
    server.advanceTime(11 * hourMs);
    await expect.poll(() => provider.renewals.length).toBe(1);
    const before = await statusOf(client);

    server.advanceTime(hourMs);

    expect([before, await statusOf(client)]).toEqual([200, 401]);
  },
);

it.each([
  ['confirmed', false],
  ['unanswered', true],
])(
  'VWC-08 AK2: with the last check %s should leave nothing to look for once the session has ended',
  async (_case, isBroken) => {
    await signIn();
    provider.isBroken = isBroken;
    server.advanceTime(12 * hourMs - 60_000);
    await expect.poll(() => provider.renewals.length).toBe(1);
    await expect.poll(isAnyPlanned).toBe(false);
    expect(await database.selectFrom('provider_grant').selectAll().execute()).toHaveLength(1);
  },
);

it('VWC-08 AK2: with a provider that gives no secret should end the session after an hour', async () => {
  provider.givesRefreshTokens = false;
  const client = await signIn();

  server.advanceTime(hourMs);

  expect(await statusOf(client)).toBe(401);
});

it('VWC-08 AK1: with administrators named by the provider should refuse to name others here', async () => {
  provider.claims = { ...jonas, groups: ['admins'] };
  const admin = await signIn();
  provider.claims = { ...claimsOf('aylin', 'Aylin Torun'), groups: ['boards'] };
  await signIn();
  const { items } = await admin.get('/api/organization/accounts', accountPageSchema);
  const aylin = items.find(({ role }) => role === 'member');

  const statuses = [];
  for (const role of ['admin', 'guest']) {
    const path = `/api/organization/accounts/${aylin?.person.id ?? ''}`;
    statuses.push((await admin.request('PATCH', path, { body: { role } })).status);
  }

  expect(items.map(({ hasProvidedAdmins }) => hasProvidedAdmins)).toEqual([true, true]);
  expect(items.map(({ comesFromProvider }) => comesFromProvider)).toEqual([true, true]);
  expect(statuses).toEqual([403, 204]);
});

it('ZUG-03 AK1: with the person signing out should forget the secret, which was never readable', async () => {
  const client = await signIn();
  const [kept] = await database.selectFrom('provider_grant').selectAll().execute();

  await client.request('POST', '/auth/logout');

  expect(kept?.sealed_token.toString('latin1')).not.toContain('secret');
  expect(await database.selectFrom('provider_grant').selectAll().execute()).toEqual([]);
});
