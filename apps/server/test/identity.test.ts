import {
  completePreferences,
  demoPersonsSchema,
  meSchema,
  personPageSchema,
  problemSchema,
} from '@zukumi/model';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { demoId } from '../src/identity/demo-persons.ts';
import { repeat } from './support/batches.ts';
import { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const lifetime = 12 * 60 * 60 * 1000;
let server: TestServer;

beforeAll(async () => {
  server = await startServer();
});

afterAll(async () => {
  await server.close();
});

function codeOf(body: unknown): string {
  return problemSchema.parse(body).code;
}

it('ZUG-02 AK4: with the sign-in page should offer one person for each kind of access', async () => {
  const { persons } = await new Client(server.url).get('/auth/demo', demoPersonsSchema);

  expect(persons.map(({ persona }) => persona)).toEqual([
    'owner',
    'admin',
    'member',
    'guest',
    'viewer',
  ]);
});

it.each([
  ['mira', 'owner'],
  ['jonas', 'admin'],
  ['aylin', 'member'],
  ['lotte', 'guest'],
  ['emil', 'member'],
] as const)('ZUG-02 AK4: with %s signed in should have the role %s', async (person, role) => {
  const client = await server.signIn(person);

  const me = await client.get('/api/me', meSchema);

  expect(me).toMatchObject({ role, person: { id: accountOf(person) } });
});

it.each([
  ['/boards/1?view=list', '/boards/1?view=list'],
  ['https://example.org/', '/'],
  ['//example.org', '/'],
  [undefined, '/'],
])('ZUG-02 AK6: with the wish to return to %s should lead to %s', async (returnTo, target) => {
  const { body } = await new Client(server.url).request('POST', '/auth/demo', {
    body: { person: 'mira', ...(returnTo !== undefined && { returnTo }) },
  });

  expect(body).toEqual({ redirectTo: target });
});

it('with an unknown person should not start a session', async () => {
  const client = new Client(server.url);

  const answer = await client.request('POST', '/auth/demo', { body: { person: 'nobody' } });

  expect(answer.status).toBe(400);
  expect(codeOf(answer.body)).toBe('unknown_person');
  expect(client.cookie).toBe('');
});

it('ZUG-02 AK2: with a foreign name pointing to this machine should refuse the sign-in', async () => {
  const response = await server.app.inject({
    method: 'POST',
    url: '/auth/demo',
    headers: { host: 'board.example.org', origin: 'http://board.example.org' },
    payload: { person: 'mira' },
  });

  expect(response.statusCode).toBe(403);
  expect(codeOf(response.json())).toBe('foreign_origin');
  expect(response.headers['set-cookie']).toBeUndefined();
});

it('with a sign-in should give a new cookie that scripts cannot read', async () => {
  const client = await server.signIn('mira');
  const before = client.cookie;

  const { headers } = await client.request('POST', '/auth/demo', { body: { person: 'mira' } });

  expect(client.cookie).not.toBe(before);
  expect(headers.get('set-cookie')).toMatch(
    /^zukumi_session=[\w-]{43}; Max-Age=43200; Path=\/; HttpOnly; SameSite=Lax$/,
  );
});

it('ZUG-03: with nobody signed in any more should still make the browser forget the pictures of boards', async () => {
  const { status, headers } = await new Client(server.url).request('POST', '/auth/forget-pictures');

  expect(status).toBe(204);
  expect(headers.get('clear-site-data')).toBe('"cache"');
  expect(headers.get('set-cookie')).toBeNull();
});

it('ZUG-03: with a sign-in should not keep the person waiting until the browser has forgotten the pictures', async () => {
  const { headers } = await new Client(server.url).request('POST', '/auth/demo', {
    body: { person: 'mira' },
  });

  expect(headers.get('clear-site-data')).toBeNull();
});

it('with another person signing in should end the previous session', async () => {
  const client = await server.signIn('mira');
  const previous = new Client(server.url);
  previous.cookie = client.cookie;
  await client.request('POST', '/auth/demo', { body: { person: 'jonas' } });

  const { status } = await previous.request('GET', '/api/me');

  expect(status).toBe(401);
});

it('ZUG-03 AK2: with a change from the tab of the person before should leave the account alone', async () => {
  const client = await server.signIn('mira');
  const { person } = meSchema.parse((await client.request('GET', '/api/me')).body);
  await client.request('POST', '/auth/demo', { body: { person: 'jonas' } });
  const before = await client.request('GET', '/api/me');

  const { status, body } = await client.request('PATCH', '/api/me/preferences', {
    body: { colorScheme: 'dark' },
    headers: { 'x-zukumi-person': person.id },
  });

  expect(status).toBe(401);
  expect(codeOf(body)).toBe('signed_out');
  expect((await client.request('GET', '/api/me')).body).toEqual(before.body);
});

it('ZUG-03 AK2: with signing out in the tab of the person before should keep the session', async () => {
  const client = await server.signIn('mira');
  const { person } = meSchema.parse((await client.request('GET', '/api/me')).body);
  await client.request('POST', '/auth/demo', { body: { person: 'jonas' } });

  const { status } = await client.request('POST', '/auth/logout', {
    headers: { 'x-zukumi-person': person.id },
  });

  expect(status).toBe(401);
  expect((await client.request('GET', '/api/me')).status).toBe(200);
});

it('with a stored session should keep neither the token nor anything it follows from', async () => {
  const client = await server.signIn('mira');
  const token = client.cookie.split('=')[1] ?? '';

  const rows = await server.database.selectFrom('session').selectAll().execute();

  expect(token).toHaveLength(43);
  expect(rows.map(({ token_hash }) => token_hash.toString('base64url'))).not.toContain(token);
  expect(rows.every(({ token_hash }) => token_hash.length === 32)).toBe(true);
});

it.each(['/api/me', '/api/accounts', '/api/boards', '/api/boards/any', '/api/boards/any/document'])(
  'with no session should refuse %s',
  async (path) => {
    const { status, body } = await new Client(server.url).request('GET', path);

    expect(status).toBe(401);
    expect(codeOf(body)).toBe('signed_out');
  },
);

it('ZUG-03 AK1: with a session just before its deadline should still work', async () => {
  const own = await startServer({ databaseUrl: server.databaseUrl });
  const client = await own.signIn('mira');
  own.advanceTime(lifetime - 10_000);

  const { status } = await client.request('GET', '/api/me');

  await own.close();
  expect(status).toBe(200);
});

it('ZUG-03 AK1: with the deadline passed should end the session', async () => {
  const own = await startServer({ databaseUrl: server.databaseUrl });
  const client = await own.signIn('mira');
  own.advanceTime(lifetime);

  const { status } = await client.request('GET', '/api/me');

  await own.close();
  expect(status).toBe(401);
});

it('ZUG-03 AK1: with a sign-out should end this session only', async () => {
  const [here, there] = await Promise.all([server.signIn('mira'), server.signIn('mira')]);
  const copy = new Client(server.url);
  copy.cookie = here.cookie;

  await here.request('POST', '/auth/logout');

  expect((await copy.request('GET', '/api/me')).status).toBe(401);
  expect((await there.request('GET', '/api/me')).status).toBe(200);
});

it.each(['/auth/logout', '/auth/logout-all'])(
  'ZUG-03: with a sign-out through %s should not keep the person waiting until the browser has forgotten the pictures',
  async (path) => {
    const client = await server.signIn('emil');

    const { headers } = await client.request('POST', path);

    expect(headers.get('clear-site-data')).toBeNull();
    expect(headers.get('set-cookie')).toContain('Max-Age=0');
  },
);

it('with a sign-out without a session should succeed all the same', async () => {
  const { status } = await new Client(server.url).request('POST', '/auth/logout');

  expect(status).toBe(204);
});

it('ZUG-03 AK3: with a sign-out everywhere should end all sessions of the person', async () => {
  const [here, there, other] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('aylin'),
    server.signIn('jonas'),
  ]);

  await here.request('POST', '/auth/logout-all');

  expect((await there.request('GET', '/api/me')).status).toBe(401);
  expect((await other.request('GET', '/api/me')).status).toBe(200);
});

it('with too many failed sign-ins from one address should refuse the next one', async () => {
  const own = await startServer({ databaseUrl: server.databaseUrl });
  const client = new Client(own.url);
  await repeat(20, () => client.request('POST', '/auth/demo', { body: { person: 'nobody' } }));

  const { status, body } = await client.request('POST', '/auth/demo', { body: { person: 'mira' } });

  await own.close();
  expect(status).toBe(429);
  expect(codeOf(body)).toBe('rate_limited');
});

it('with 300 sign-ins from one address should refuse the next one for a while', async () => {
  const own = await startServer({ databaseUrl: server.databaseUrl });
  const client = new Client(own.url);
  const signIn = (address: string) =>
    client.request('POST', '/auth/demo', {
      body: { person: 'mira' },
      headers: { 'x-forwarded-for': address },
    });
  const accepted = await repeat(300, () => signIn('198.51.100.1'));

  const [refused, other] = await Promise.all([signIn('198.51.100.1'), signIn('198.51.100.2')]);

  await own.close();
  expect(accepted.every(({ status }) => status === 200)).toBe(true);
  expect(refused.status).toBe(429);
  expect(refused.headers.get('retry-after')).toBe('60');
  expect(other.status).toBe(200);
});

it('with failed sign-ins should tell addresses apart by what the entry has added', async () => {
  const own = await startServer({ databaseUrl: server.databaseUrl });
  const client = new Client(own.url);
  await repeat(20, (index) =>
    client.request('POST', '/auth/demo', {
      body: { person: 'nobody' },
      headers: { 'x-forwarded-for': `203.0.113.${String(index)}, 198.51.100.1` },
    }),
  );

  const [same, other] = await Promise.all(
    ['198.51.100.1', '198.51.100.2'].map((address) =>
      client.request('POST', '/auth/demo', {
        body: { person: 'mira' },
        headers: { 'x-forwarded-for': address },
      }),
    ),
  );

  await own.close();
  expect(same?.status).toBe(429);
  expect(other?.status).toBe(200);
});

it('with too many requests of one person should refuse the next one for a while', async () => {
  const own = await startServer({ databaseUrl: server.databaseUrl });
  const [client, other] = await Promise.all([own.signIn('mira'), own.signIn('jonas')]);
  const accepted = await repeat(300, () => client.request('GET', '/api/me'));

  const refused = await client.request('GET', '/api/me');
  const allowed = await other.request('GET', '/api/me');
  const connecting = LiveConnection.open(client, demoId('board/en'));

  await expect(connecting).rejects.toThrow('Refused with 429 for 60 s');
  await own.close();
  expect(accepted.every(({ status }) => status === 200)).toBe(true);
  expect(refused.status).toBe(429);
  expect(refused.headers.get('retry-after')).toBe('60');
  expect(allowed.status).toBe(200);
});

it('PER-03 AK5: with a higher level suggested on one device should know that on another', async () => {
  const [here, elsewhere] = [await server.signIn('jonas'), await server.signIn('jonas')];
  const { preferences: before } = await elsewhere.get('/api/me', meSchema);

  await here.request('PATCH', '/api/me/preferences', { body: { levelHintShown: true } });

  const { preferences: after } = await elsewhere.get('/api/me', meSchema);
  expect([before.levelHintShown, after.levelHintShown]).toEqual([false, true]);
});

it('with nothing chosen yet should answer with the default preferences', async () => {
  const client = await server.signIn('emil');

  const { preferences } = await client.get('/api/me', meSchema);

  expect(preferences).toMatchObject({
    language: null,
    colorScheme: 'system',
    showOwnPointer: true,
    toolDefaults: { note: { format: 'normal', scale: 1, color: 'straw' } },
  });
});

it('with preferences saved by an older version should fill in what is missing', async () => {
  const stored = { colorScheme: 'dark', toolDefaults: { note: { color: 'mint' } } } as const;
  await server.database
    .insertInto('preference')
    .values({
      account_id: accountOf('lotte'),
      data: JSON.stringify(stored),
      updated_at: new Date(),
    })
    .execute();
  const client = await server.signIn('lotte');

  const { preferences } = await client.get('/api/me', meSchema);

  expect(preferences).toEqual(completePreferences(stored));
  expect(preferences).toMatchObject({
    colorScheme: 'dark',
    wheel: 'pan',
    toolDefaults: { note: { color: 'mint', format: 'normal' } },
  });
});

it('PER-06 AK1: with the dark scheme chosen should leave the scheme of everybody else alone', async () => {
  const [mira, aylin] = [await server.signIn('mira'), await server.signIn('aylin')];
  const { preferences: before } = await aylin.get('/api/me', meSchema);

  await mira.request('PATCH', '/api/me/preferences', { body: { colorScheme: 'dark' } });

  expect((await mira.get('/api/me', meSchema)).preferences.colorScheme).toBe('dark');
  expect((await aylin.get('/api/me', meSchema)).preferences).toEqual(before);
});

it('with changes from two tabs should keep both', async () => {
  const client = await server.signIn('jonas');
  await client.request('PATCH', '/api/me/preferences', { body: { language: 'de' } });

  const { body } = await client.request('PATCH', '/api/me/preferences', {
    body: { showOwnPointer: false },
  });

  expect(body).toMatchObject({ language: 'de', showOwnPointer: false, colorScheme: 'system' });
});

it('ZUS-06 AK1: with a tab that names only some kinds of notifications should keep the others', async () => {
  const client = await server.signIn('jonas');
  await client.request('PATCH', '/api/me/preferences', {
    body: { notifications: { mention: false } },
  });

  const { body } = await client.request('PATCH', '/api/me/preferences', {
    body: { notifications: { reply: false }, wheel: 'zoom' },
  });

  expect(body).toMatchObject({
    wheel: 'zoom',
    notifications: { mention: false, reply: false, invited: true },
  });
});

it.each([
  ['an unknown setting', { theme: 'dark' }],
  ['an unknown value', { colorScheme: 'blue' }],
  ['a list', []],
])('with %s should refuse the preferences', async (_case, body) => {
  const client = await server.signIn('jonas');

  const answer = await client.request('PATCH', '/api/me/preferences', { body });

  expect(answer.status).toBe(400);
  expect(codeOf(answer.body)).toBe('invalid_request');
});

it('with the list of people should sort by name and tell nothing but how to show them', async () => {
  const client = await server.signIn('mira');

  const { body } = await client.request('GET', '/api/accounts');

  const { items, next } = personPageSchema.parse(body);
  expect(items.map(({ name }) => name?.split(' ')[0])).toEqual([
    'Aylin',
    'Emil',
    'Jonas',
    'Lotte',
    'Mira',
  ]);
  expect(next).toBeNull();
  expect(Object.keys((body as { items: object[] }).items[0] ?? {})).toEqual([
    'id',
    'name',
    'color',
    'label',
  ]);
});

it('with a guest should not show who belongs to the organization', async () => {
  const client = await server.signIn('lotte');

  const { status } = await client.request('GET', '/api/accounts');

  expect(status).toBe(403);
});

it('with a null character instead of a person should refuse it without asking the database', async () => {
  const { status, body } = await new Client(server.url).request('POST', '/auth/demo', {
    body: { person: '\u0000', returnTo: '/\u0000' },
  });

  expect(status).toBe(400);
  expect(codeOf(body)).toBe('unknown_person');
});

it.each([
  'x',
  'eyJuYW1lIjoxfQ',
  'bnVsbA',
  Buffer.from(JSON.stringify({ name: '\u0000', id: accountOf('mira') })).toString('base64url'),
])('with the made-up cursor %s should refuse the request', async (cursor) => {
  const client = await server.signIn('mira');

  const { status } = await client.request('GET', `/api/accounts?cursor=${cursor}`);

  expect(status).toBe(400);
});

it('with personal answers should forbid browsers to keep them', async () => {
  const client = await server.signIn('mira');

  const { headers } = await client.request('GET', '/api/me');

  expect(headers.get('cache-control')).toBe('no-store');
});
