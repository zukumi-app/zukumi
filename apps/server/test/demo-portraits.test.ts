import { meSchema, demoPersonsSchema } from '@zukumi/model/service';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { AccountPictures } from '../src/account-pictures/account-pictures.ts';
import { createDemoPortraits } from '../src/demo/demo-content.ts';
import { demoPersons } from '../src/identity/demo-persons.ts';
import { demoPortraits } from '../src/identity/demo-portraits.ts';
import { connect } from '../src/database/database.ts';
import { plainAnswer } from './support/plain-answer.ts';
import { accountOf, createDemoDatabase, startServer, type TestServer } from './support/server.ts';

let server: TestServer;

/** As in an installation: the setup first, then the server. */
beforeAll(async () => {
  const databaseUrl = await createDemoDatabase();
  const database = connect(databaseUrl);
  await createDemoPortraits(database);
  await database.destroy();
  server = await startServer({ databaseUrl });
  await server.app.get(AccountPictures).placeDemoPortraits();
});

afterAll(async () => {
  await server.close();
});

const stored = () =>
  server.database
    .selectFrom('account_picture')
    .select(['id', 'account_id as account'])
    .orderBy('id')
    .execute();

it('ZUG-01: with the demo should show everybody to choose with a picture, without a session', async () => {
  const { persons } = demoPersonsSchema.parse(
    await (await fetch(new URL('/auth/demo', server.url))).json(),
  );

  const answers = await Promise.all(
    persons.map(({ picture = '' }) => fetch(new URL(picture, server.url))),
  );

  const sizes = await Promise.all(
    answers.map(async (answer) => sharp(Buffer.from(await answer.arrayBuffer())).metadata()),
  );
  expect(answers.map(({ status }) => status)).toEqual(demoPersons.map(() => 200));
  expect(sizes.map(({ format, width, height }) => [format, width, height])).toEqual(
    demoPersons.map(() => ['png', 128, 128]),
  );
});

it('ZUG-01: with a person nobody offers should have no picture to choose', async () => {
  const { status } = await fetch(new URL('/auth/demo/nobody/picture', server.url));

  expect(status).toBe(404);
});

it('ZUG-01: with a demo person signed in should show the picture to colleagues until they want the figure', async () => {
  const [mira, emil] = await Promise.all([server.signIn('mira'), server.signIn('emil')]);
  const { picture } = await mira.get('/api/me', meSchema);
  const path = `/api/accounts/${accountOf('mira')}/picture/${picture ?? ''}`;

  const before = await plainAnswer(emil, 'GET', path, { headers: {} });
  await mira.request('PATCH', '/api/me/preferences', { body: { showOwnPicture: false } });
  const after = await plainAnswer(emil, 'GET', path, { headers: {} });

  expect([before.status, after.status]).toEqual([200, 404]);
});

it('ZUG-01: with another start should change no picture and replace a former drawing', async () => {
  const before = await stored();
  await createDemoPortraits(server.database);
  const unchanged = await stored();
  await server.database
    .updateTable('account_picture')
    .set({ id: randomUUID() })
    .where('account_id', '=', accountOf('jonas'))
    .execute();

  await createDemoPortraits(server.database);

  expect(before).toHaveLength(demoPortraits.length);
  expect(unchanged).toEqual(before);
  expect(await stored()).toEqual(before);
});
