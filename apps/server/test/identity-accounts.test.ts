import { completePreferences, meSchema, personPageSchema } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { orderDeletion } from './support/account-deletion.ts';
import { Client } from './support/client.ts';
import { accountOf, startServer } from './support/server.ts';
import { codeOf, prepareTests, server } from './identity-setup.ts';

prepareTests();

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
    colorScheme: 'light',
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

  expect(body).toMatchObject({ language: 'de', showOwnPointer: false, colorScheme: 'light' });
});

it('with the first changes ever from many tabs at once should keep all of them', async () => {
  const own = await startServer();
  const client = await own.signIn('lotte');
  const changes = [
    { language: 'de' },
    { largerText: true },
    { strongerContrast: true },
    { wheel: 'zoom' },
    { motion: 'reduced' },
  ];

  await Promise.all(
    changes.map((body) => client.request('PATCH', '/api/me/preferences', { body })),
  );

  const { preferences } = await client.get('/api/me', meSchema);
  await own.close();
  expect(preferences).toMatchObject({
    ...{ language: 'de', largerText: true, strongerContrast: true },
    ...{ wheel: 'zoom', motion: 'reduced' },
  });
});

it('BAR-09 AK3: with choices for accessibility should apply on every device and be unreadable in the database', async () => {
  const [here, elsewhere] = [await server.signIn('mira'), await server.signIn('mira')];

  await here.request('PATCH', '/api/me/preferences', {
    body: { largerText: true, motion: 'reduced', snapping: 'strong' },
  });

  const { preferences } = await elsewhere.get('/api/me', meSchema);
  const row = await server.database
    .selectFrom('preference')
    .selectAll()
    .where('account_id', '=', accountOf('mira'))
    .executeTakeFirstOrThrow();
  expect(preferences).toMatchObject({ largerText: true, motion: 'reduced', snapping: 'strong' });
  expect(row.data).toMatchObject({ snapping: 'strong' });
  expect(`${JSON.stringify(row.data)}${String(row.sealed)}`).not.toMatch(
    /larger|contrast|motion|reduced/i,
  );
});

it('BAR-09 AK3: with a server that has another key should not destroy what it cannot read', async () => {
  const own = await startServer();
  const sealed = Buffer.from('Written with the right key');
  const client = await own.signIn('lotte');
  await own.database
    .insertInto('preference')
    .values({ account_id: accountOf('lotte'), data: '{}', sealed, updated_at: new Date() })
    .execute();

  const { body } = await client.request('PATCH', '/api/me/preferences', {
    body: { wheel: 'zoom' },
  });

  const row = await own.database
    .selectFrom('preference')
    .select(['data', 'sealed'])
    .where('account_id', '=', accountOf('lotte'))
    .executeTakeFirstOrThrow();
  await own.close();
  expect(body).toMatchObject({ wheel: 'zoom', largerText: false });
  expect(row).toEqual({ data: { wheel: 'zoom' }, sealed });
});

it('BAR-09 AK3: with a choice stored openly by an older version should seal it with the next change', async () => {
  const own = await startServer();
  await own.database
    .insertInto('preference')
    .values({
      account_id: accountOf('lotte'),
      data: JSON.stringify({ motion: 'reduced' }),
      updated_at: new Date(),
    })
    .execute();
  const client = await own.signIn('lotte');

  const { body } = await client.request('PATCH', '/api/me/preferences', {
    body: { wheel: 'zoom' },
  });

  const { data } = await own.database
    .selectFrom('preference')
    .select('data')
    .where('account_id', '=', accountOf('lotte'))
    .executeTakeFirstOrThrow();
  await own.close();
  expect(body).toMatchObject({ motion: 'reduced', wheel: 'zoom' });
  expect(data).toEqual({ wheel: 'zoom' });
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
  const sent = z.object({ items: z.array(z.looseObject({})) }).parse(body);
  expect(Object.keys(sent.items[0] ?? {})).toEqual(['id', 'name', 'color', 'label']);
});

it('ZUG-09 AK2: with somebody blocked or about to be deleted should not offer them until they are back', async () => {
  const mira = await server.signIn('mira');
  const accountPath = (person: 'emil' | 'jonas') =>
    `/api/organization/accounts/${accountOf(person)}`;
  const offered = async () => {
    const { items } = await mira.get('/api/accounts', personPageSchema);
    return items.map(({ name }) => name?.split(' ')[0]);
  };
  await mira.request('PUT', `${accountPath('emil')}/block`);
  await orderDeletion(mira, accountOf('jonas'));
  const during = await offered();

  await mira.request('DELETE', `${accountPath('jonas')}/deletion`);
  await mira.request('DELETE', `${accountPath('emil')}/block`);
  await mira.request('DELETE', `${accountPath('jonas')}/block`);

  expect(during).toEqual(['Aylin', 'Lotte', 'Mira']);
  expect(await offered()).toEqual(['Aylin', 'Emil', 'Jonas', 'Lotte', 'Mira']);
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
