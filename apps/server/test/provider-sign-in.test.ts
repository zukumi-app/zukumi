import { demoPersonsSchema, meSchema } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { migrations } from '../src/database/migrations.ts';
import { migrate } from '../src/database/migrator.ts';
import { usualClaims } from '../src/identity/claim-names.ts';
import { prepareOrganization } from '../src/identity/prepare-organization.ts';
import { createDatabase } from './database.ts';
import { givePictures } from './support/account-pictures.ts';
import { Client } from './support/client.ts';
import { claimsOf, FakeProvider, providerIssuer, type Claims } from './support/fake-provider.ts';
import { startServer, type TestServer } from './support/server.ts';

const minuteMs = 60_000;

const picture = { from: 'claim', claim: 'picture', hosts: ['photos.example.org'] } as const;
const mira = claimsOf('mira', 'Mira Sandhoff');
const jonas = claimsOf('jonas', 'Jonas Perlich');

let server: TestServer;
let database: Database;
let provider: FakeProvider;

beforeEach(async () => {
  const databaseUrl = await createDatabase();
  database = connect(databaseUrl);
  await migrate(database, migrations);
  await prepareOrganization(database, 'Mira@example.org');
  await database
    .updateTable('organization')
    .set({ allowed_domains: ['example.org'] })
    .execute();
  provider = new FakeProvider();
  server = await startServer({
    databaseUrl,
    oidc: { client: provider, admittedGroup: null, adminGroup: null, claims: usualClaims, picture },
  });
});

afterEach(async () => {
  await server.close();
  await database.destroy();
});

interface Step {
  readonly location: string;
  readonly cookies: readonly string[];
}

/** One step of the browser, which shows where it is sent next instead of going there. */
async function visit(path: string, cookie = ''): Promise<Step> {
  const response = await fetch(new URL(path, server.url), {
    redirect: 'manual',
    headers: { cookie },
  });
  await response.body?.cancel();
  expect(response.status).toBe(302);
  return {
    location: response.headers.get('location') ?? '',
    cookies: response.headers.getSetCookie(),
  };
}

const pairOf = (cookie = ''): string => cookie.split(';', 1)[0] ?? '';

/** Up to the moment in which the provider sends the browser back. */
async function begin(returnTo = '/'): Promise<{ back: string; cookie: string }> {
  const { location, cookies } = await visit(
    `/auth/oidc/start?${new URLSearchParams({ returnTo }).toString()}`,
  );
  const state = new URL(location).searchParams.get('state') ?? '';
  return { back: `/auth/oidc/callback?code=code&state=${state}`, cookie: pairOf(cookies[0]) };
}

async function signIn(claims: Claims, returnTo?: string): Promise<Step> {
  provider.claims = claims;
  const { back, cookie } = await begin(returnTo);
  return visit(back, cookie);
}

/** The browser after signing in. */
function browserOf({ cookies }: Step): Client {
  const client = new Client(server.url);
  client.cookie = pairOf(cookies[0]);
  return client;
}

interface AccountRow {
  readonly subject: string;
  readonly role: string;
  readonly name: string;
  readonly email: string | null;
}

function accounts(): Promise<AccountRow[]> {
  return database
    .selectFrom('account')
    .select(['subject', 'role', 'display_name as name', 'email'])
    .orderBy('subject')
    .execute();
}

async function countSessions(): Promise<number> {
  return (await database.selectFrom('session').select('created_at').execute()).length;
}

/** Another server for the same people, on which membership in a group decides. */
async function withGroup<T>(test: () => Promise<T>): Promise<T> {
  const usual = server;
  const groups = { admittedGroup: 'boards', adminGroup: 'admins' };
  const oidc = { client: provider, ...groups, claims: usualClaims, picture: null };
  server = await startServer({ databaseUrl: usual.databaseUrl, oidc });
  try {
    return await test();
  } finally {
    await server.close();
    server = usual;
  }
}

it('ZUG-01 AK1: with a board link opened should lead back to exactly this board, signed in', async () => {
  const step = await signIn(jonas, '/boards/1?view=list');

  const me = await browserOf(step).get('/api/me', meSchema);
  expect(step.location).toBe('/boards/1?view=list');
  expect(me).toMatchObject({ role: 'member', person: { name: 'Jonas Perlich' } });
});

it('ZUG-01 AK3: with a sign-in begun should bind it to the browser and store no secret of it', async () => {
  const { cookies } = await visit('/auth/oidc/start');

  const [row] = await database.selectFrom('sign_in_attempt').selectAll().execute();
  const [, token = ''] = pairOf(cookies[0]).split('=');
  expect(cookies[0]).toMatch(
    /^zukumi_sign_in=[\w-]{43}; Max-Age=600; Path=\/; HttpOnly; SameSite=Lax$/,
  );
  expect(JSON.stringify(row)).not.toContain(token);
  expect(row?.browser_hash).toHaveLength(32);
});

it('ZUG-01 AK3: with the same answer sent twice should sign in only once', async () => {
  const { back, cookie } = await begin();
  await visit(back, cookie);

  const { location, cookies } = await visit(back, cookie);

  expect(location).toBe('/sign-in?problem=expired');
  expect(cookies).toEqual([]);
  expect(await countSessions()).toBe(1);
});

it('ZUG-01 AK3: with the answer opened in another browser should not sign in there', async () => {
  const { back } = await begin();
  const other = await begin();

  const answers = [await visit(back), await visit(back, other.cookie)];

  expect(answers.map(({ location }) => location)).toEqual([
    '/sign-in?problem=expired',
    '/sign-in?problem=expired',
  ]);
  expect(await countSessions()).toBe(0);
});

it('ZUG-01 AK3: with two tabs at the provider should let both come back to their own page', async () => {
  const first = await begin('/boards/1');
  const { location, cookies } = await visit('/auth/oidc/start?returnTo=/boards/2', first.cookie);
  const state = new URL(location).searchParams.get('state') ?? '';

  const answers = [
    await visit(`/auth/oidc/callback?code=code&state=${state}`, first.cookie),
    await visit(first.back, first.cookie),
  ];

  expect(pairOf(cookies[0])).toBe(first.cookie);
  expect(answers.map((answer) => answer.location)).toEqual(['/boards/2', '/boards/1']);
});

it('ZUG-01: with the person turning back at the provider should record no failed attempt', async () => {
  const { back, cookie } = await begin('/boards/1');

  const { location } = await visit(`${back}&error=access_denied`, cookie);

  const events = await database.selectFrom('audit_event').select('action').execute();
  expect(location).toBe('/sign-in?problem=failed&returnTo=%2Fboards%2F1');
  expect(events).toEqual([]);
});

it('ZUG-01 AK3: with an answer after more than ten minutes should ask to begin again', async () => {
  const { back, cookie } = await begin();
  server.advanceTime(10 * minuteMs);

  expect((await visit(back, cookie)).location).toBe('/sign-in?problem=expired');
});

it('ZUG-01 AK2: with an answer that cannot be trusted should start no session and record the attempt', async () => {
  const { back, cookie } = await begin('/boards/1');
  provider.isBroken = true;

  const { location, cookies } = await visit(back, cookie);

  const events = await database.selectFrom('audit_event').select(['action', 'target_id']).execute();
  expect(location).toBe('/sign-in?problem=failed&returnTo=%2Fboards%2F1');
  expect(cookies).toEqual([]);
  expect(events).toEqual([{ action: 'sign_in_failed', target_id: null }]);
  expect(await accounts()).toEqual([]);
});

it('ZUG-01 AK4: with a wish to return to another site should lead to the overview', async () => {
  expect((await signIn(jonas, 'https://example.com/')).location).toBe('/');
});

const unfit: [string, Partial<Claims>][] = [
  ['another domain', { email: 'eve@example.com' }],
  ['an address nobody has verified', { email_verified: false }],
  ['no address', { email: undefined }],
];

it.each(unfit)(
  'ZUG-01 AK5: with %s and no group should create no account',
  async (_case, change) => {
    const { location } = await signIn({ ...jonas, ...change });

    expect(location).toBe('/sign-in?problem=not_admitted');
    expect(await accounts()).toEqual([]);
  },
);

it('ZUG-01 AK5: with the admitted group should create an account whatever the domain is', async () => {
  const elsewhere = { ...jonas, email: 'jonas@example.com', groups: ['boards'] };

  await withGroup(() => signIn(elsewhere));

  expect(await accounts()).toMatchObject([{ subject: 'jonas', role: 'member' }]);
});

it('ZUG-01 AK5: with somebody taken out of the group should let them in no longer', async () => {
  const elsewhere = { ...jonas, email: 'jonas@example.com' };

  const locations = await withGroup(async () => [
    (await signIn({ ...elsewhere, groups: ['boards'] })).location,
    (await signIn({ ...elsewhere, name: 'Other', groups: [] })).location,
  ]);

  expect(locations).toEqual(['/', '/sign-in?problem=not_admitted']);
  expect(await accounts()).toMatchObject([{ name: 'Jonas Perlich' }]);
});

const addresses: [string, Partial<Claims>, string | null][] = [
  ['no address', { email: undefined, email_verified: undefined }, 'jonas@example.org'],
  [
    'another address and no word about it',
    { email: 'new@example.org', email_verified: undefined },
    'jonas@example.org',
  ],
  ['an address that is not verified', { email: 'new@example.org', email_verified: false }, null],
  ['another verified address', { email: 'new@example.org' }, 'new@example.org'],
];

it.each(addresses)(
  'VWC-08 AK2: with %s given later should store only what is verified',
  async (_case, given, expected) => {
    await signIn(jonas);

    const { location } = await signIn({ ...jonas, ...given });

    expect(location).toBe('/');
    expect(await accounts()).toMatchObject([{ email: expected }]);
  },
);

it('VWC-08 AK2: with only a login given later should keep the name', async () => {
  await signIn(jonas);

  await signIn({ ...jonas, name: undefined, preferred_username: 'j.perlich' });

  expect(await accounts()).toMatchObject([{ name: 'Jonas Perlich' }]);
});

it('ZUG-01 AK5: with an address that is not verified should not let anybody new in', async () => {
  const { location } = await signIn({ ...jonas, email_verified: undefined });

  expect(location).toBe('/sign-in?problem=not_admitted');
  expect(await accounts()).toEqual([]);
});

it('ZUG-01 AK5: with an allowed domain but outside of the group should let nobody in', async () => {
  const locations = await withGroup(async () => [
    (await signIn({ ...jonas, groups: [] })).location,
    (await signIn({ ...jonas, groups: ['boards'] })).location,
    (await signIn({ ...jonas, groups: [] })).location,
  ]);

  const refused = '/sign-in?problem=not_admitted';
  expect(locations).toEqual([refused, '/', refused]);
});

it('ZUG-01: with 20 failed ways back in a minute should refuse more from this address', async () => {
  const { back, cookie } = await begin();
  const ways = await Promise.all(Array.from({ length: 20 }, () => begin()));
  provider.isBroken = true;
  for (const way of ways) await visit(way.back, way.cookie);
  provider.isBroken = false;

  const answers = [await visit(back, cookie), await visit('/auth/oidc/start')];

  expect(answers.map(({ location }) => location)).toEqual([
    '/sign-in?problem=rate_limited',
    '/sign-in?problem=rate_limited',
  ]);
  expect(await countSessions()).toBe(0);
});

it('ZUG-01: with 30 ways back that belong to no sign-in should still let the address sign in', async () => {
  const { back, cookie } = await begin();
  for (let count = 0; count < 30; count += 1) await visit('/auth/oidc/callback?state=unknown');

  expect((await visit(back, cookie)).location).toBe('/');
});

it('ZUG-03: with 300 ways out in a minute should refuse more from this address', async () => {
  for (let count = 0; count < 300; count += 1) await visit('/auth/oidc/leave');

  expect((await visit('/auth/oidc/leave')).location).toBe('/sign-in?problem=rate_limited');
});

it('VWC-08 AK1: with the group that administers given and taken should change the role and record it', async () => {
  const roles = await withGroup(async () => {
    const seen: string[] = [];
    for (const groups of [['boards'], ['admins'], ['boards']]) {
      await signIn({ ...jonas, groups });
      seen.push(...(await accounts()).map(({ role }) => role));
    }
    return seen;
  });

  const events = await database
    .selectFrom('audit_event')
    .select(['action', 'actor_id as actor', 'before', 'after'])
    .where('action', 'in', ['account.created', 'account.role_changed'])
    .orderBy('happened_at')
    .execute();
  expect(roles).toEqual(['member', 'admin', 'member']);
  expect(events).toEqual([
    { action: 'account.created', actor: null, before: null, after: 'member' },
    { action: 'account.role_changed', actor: null, before: 'member', after: 'admin' },
    { action: 'account.role_changed', actor: null, before: 'admin', after: 'member' },
  ]);
});

it('VWC-08 AK1: with an owner outside of the group that administers should keep them the owner', async () => {
  await signIn(mira);

  await withGroup(() => signIn({ ...mira, groups: ['boards'] }));

  expect(await accounts()).toMatchObject([{ subject: 'mira', role: 'owner' }]);
});

it('ZUG-01 AK5: with an owner outside of the group should still let them in', async () => {
  const outside = { ...mira, email_verified: false, groups: [] };

  const { location } = await withGroup(async () => {
    await signIn(mira);
    return signIn(outside);
  });

  expect(location).toBe('/');
});

it('ZUG-01 AK5: with no group and the domains taken away should keep existing accounts', async () => {
  await signIn(jonas);
  await database.updateTable('organization').set({ allowed_domains: [] }).execute();

  expect((await signIn(jonas)).location).toBe('/');
  expect((await signIn(claimsOf('emil', 'Emil'))).location).toBe('/sign-in?problem=not_admitted');
});

it('with attempts that have ended should delete them when the next one begins', async () => {
  await begin();
  server.advanceTime(10 * minuteMs);

  await begin();

  const left = await database.selectFrom('sign_in_attempt').select('state').execute();
  expect(left).toHaveLength(1);
});

it('VWC-08 AK3: with the named address signing in should make exactly this person the owner', async () => {
  await signIn(jonas);
  await signIn(mira);
  await signIn({ ...mira, sub: 'somebody-else' });

  await prepareOrganization(database, 'jonas@example.org');
  await signIn(jonas);

  const roles = (await accounts()).map(({ subject, role }) => [subject, role]);
  const named = await database
    .selectFrom('organization')
    .select('first_owner_email')
    .executeTakeFirstOrThrow();
  expect(roles).toEqual([
    ['jonas', 'member'],
    ['mira', 'owner'],
    ['somebody-else', 'member'],
  ]);
  expect(named.first_owner_email).toBeNull();
});

it('VWC-08 AK3: with somebody named only after signing in should make them the owner the next time', async () => {
  await signIn(jonas);
  await prepareOrganization(database, 'jonas@example.org');

  await signIn(jonas);

  expect(await accounts()).toMatchObject([{ subject: 'jonas', role: 'owner' }]);
});

it('ZUG-01: with another name at the provider should take it over and keep the account', async () => {
  const before = await browserOf(await signIn(jonas)).get('/api/me', meSchema);

  const changed = { ...jonas, name: 'Jonas Sandhoff', email: 'sandhoff@example.org' };
  const after = await browserOf(await signIn(changed)).get('/api/me', meSchema);

  expect(after.person).toEqual({ ...before.person, name: 'Jonas Sandhoff' });
  expect(await accounts()).toMatchObject([{ email: 'sandhoff@example.org', role: 'member' }]);
});

it('ZUG-03 AK1: with a blocked account should stay outside, as somebody without an account', async () => {
  await signIn(jonas);
  await database.updateTable('account').set({ blocked_at: new Date() }).execute();
  await database.deleteFrom('session').execute();

  const { location } = await signIn({ ...jonas, name: 'Other' });

  expect(location).toBe('/sign-in?problem=not_admitted');
  expect(await countSessions()).toBe(0);
  expect(await accounts()).toMatchObject([{ name: 'Jonas Perlich' }]);
});

it('ZUG-03: with somebody else signing in should end the session before', async () => {
  const first = await signIn(jonas);
  provider.claims = mira;
  const { back, cookie } = await begin();

  await visit(back, `${pairOf(first.cookies[0])}; ${cookie}`);

  expect((await browserOf(first).request('GET', '/api/me')).status).toBe(401);
});

it('ZUG-01: with a provider that does not answer should lead back and say so', async () => {
  provider.isBroken = true;

  const { location, cookies } = await visit('/auth/oidc/start?returnTo=/boards/1');

  expect(location).toBe('/sign-in?problem=unavailable&returnTo=%2Fboards%2F1');
  expect(cookies).toEqual([]);
});

it('ZUG-03: with signing out at the provider as well should come back to the sign-in page', async () => {
  const { location } = await visit('/auth/oidc/leave');

  expect(location).toBe(
    `${providerIssuer}/logout?to=${encodeURIComponent(`${server.url}/sign-in`)}`,
  );
});

it('ZUG-02 AK2: with a provider should offer no demo person and refuse to be one', async () => {
  const client = new Client(server.url);

  const { persons } = await client.get('/auth/demo', demoPersonsSchema);
  const { status } = await client.request('POST', '/auth/demo', { body: { person: 'mira' } });
  const portrait = await client.request('GET', '/auth/demo/mira/picture');

  expect(persons).toEqual([]);
  expect(status).toBe(400);
  expect(portrait.status).toBe(404);
});

it('ZUG-01: with a provider that never answers about the picture should sign in at once', async () => {
  const asked = vi.spyOn(provider, 'describe').mockReturnValue(Promise.withResolvers().promise);

  const { location, cookies } = await signIn(mira);

  expect(location).toBe('/');
  expect(cookies).not.toEqual([]);
  expect(asked).toHaveBeenCalled();
});

/** Names an address nobody has allowed, so signing in changes no picture. */
const untouched: Claims = { ...mira, picture: 'https://elsewhere.example.org/mira' };

const countPictures = async (): Promise<number> =>
  (await database.selectFrom('account_picture').select('id').execute()).length;

it('ZUG-01: with the picture gone at the provider should remove it after the next sign-in', async () => {
  await signIn(untouched);
  await givePictures(database);

  await signIn(mira);

  await expect.poll(countPictures).toBe(0);
});

it('ZUG-01: with pictures switched off should delete all of them at the start', async () => {
  await signIn(untouched);
  await givePictures(database);
  const before = await countPictures();

  await withGroup(countPictures);

  expect([before, await countPictures()]).toEqual([1, 0]);
});
