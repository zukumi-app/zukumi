import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import { meSchema, personPageSchema } from '@zukumi/model/service';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { AccountPictures } from '../src/account-pictures/account-pictures.ts';
import { DownloadRefused, type PictureSource } from '../src/account-pictures/download-picture.ts';
import { connect } from '../src/database/database.ts';
import type { ExternalIdentity } from '../src/identity/identity-provider.ts';
import { BoardFiles } from '../src/keeper/board-files.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import type { Client } from './support/client.ts';
import { repeat } from './support/batches.ts';
import { asKeeper } from './support/keeper.ts';
import { pictures } from './support/pictures.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const source = { from: 'claim', url: new URL('https://photos.example.org/me') } as const;
const aylin = accountOf('aylin');
let server: TestServer;
let emil: Client;
let organization: Id;

beforeAll(async () => {
  server = await startServer();
  emil = await server.signIn('emil');
  const account = await server.database
    .selectFrom('account')
    .select('organization_id')
    .where('id', '=', aylin)
    .executeTakeFirstOrThrow();
  organization = account.organization_id;
});

beforeEach(async () => {
  await server.app.get(AccountPictures).remove(aylin);
});

afterAll(async () => {
  await server.close();
});

/** Lets the provider answer with these bytes, or with none. */
async function renew(download: () => Promise<Buffer | null>): Promise<void> {
  const person = { id: aylin, name: 'Aylin Torun', color: 'ocean', label: null } as const;
  await server.app.get(AccountPictures).renew({ person, organization }, source, download);
}

const stored = async (): Promise<Id | undefined> =>
  (
    await server.database
      .selectFrom('account_picture')
      .select('id')
      .where('account_id', '=', aylin)
      .executeTakeFirst()
  )?.id;

async function pictureOf(bytes: Buffer = pictures.png): Promise<Id> {
  await renew(() => Promise.resolve(bytes));
  const id = await stored();
  if (id === undefined) throw new Error('There is no picture');
  return id;
}

const show = (picture: Id, headers: Record<string, string>, account = aylin): Promise<Response> =>
  fetch(new URL(`/api/accounts/${account}/picture/${picture}`, server.url), { headers });

const filesOf = (picture: Id): Promise<string[]> =>
  readdir(join(server.mediaDirectory, picture)).catch(() => []);

/** Lets the keeper do what is due within a day. */
async function keep(): Promise<void> {
  const keeper = connect(asKeeper(server.databaseUrl));
  const files = new BoardFiles(server.mediaDirectory);
  const then = new Date(Date.now() + 24 * 60 * 60_000);
  while ((await executeNextOrder(keeper, files, then)) !== null);
  await keeper.destroy();
}

it('ZUG-01: with a picture at the provider should show a small one to colleagues', async () => {
  const picture = await pictureOf();

  const response = await show(picture, { cookie: emil.cookie });

  const { width, height } = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect({ width, height }).toEqual({ width: 128, height: 128 });
});

it('ZUG-01: with nobody signed in should show no picture', async () => {
  const picture = await pictureOf();

  expect((await show(picture, {})).status).toBe(401);
});

it('ZUG-01: with the id of somebody else should not show the picture', async () => {
  const picture = await pictureOf();

  const response = await show(picture, { cookie: emil.cookie }, accountOf('emil'));

  expect(response.status).toBe(404);
});

it('ZUG-01: with the figure chosen should show the picture to nobody else', async () => {
  const own = await server.signIn('aylin');
  const picture = await pictureOf();
  const nameIn = async (client: Client): Promise<unknown> => {
    const { items } = await client.get('/api/accounts', personPageSchema);
    return items.find(({ id }) => id === aylin)?.picture;
  };
  const before = await nameIn(emil);

  await own.request('PATCH', '/api/me/preferences', { body: { showOwnPicture: false } });

  const [others, mine, me] = await Promise.all([
    show(picture, { cookie: emil.cookie }),
    show(picture, { cookie: own.cookie }),
    own.get('/api/me', meSchema),
  ]);
  const after = await nameIn(emil);
  await own.request('PATCH', '/api/me/preferences', { body: { showOwnPicture: true } });
  expect([before, after]).toEqual([picture, undefined]);
  expect([others.status, mine.status]).toEqual([404, 200]);
  expect(me).toMatchObject({ picture, preferences: { showOwnPicture: false } });
  expect(me.person).not.toHaveProperty('picture');
});

it('ZUG-01: with the same picture again should keep its id', async () => {
  const before = await pictureOf();

  expect(await pictureOf()).toBe(before);
});

it('ZUG-01: with another picture should delete the file of the old one alone', async () => {
  const old = await pictureOf();
  const picture = await pictureOf(pictures.jpeg);

  await keep();

  expect(picture).not.toBe(old);
  expect(await filesOf(old)).toEqual([]);
  expect(await filesOf(picture)).toHaveLength(1);
});

it('ZUG-01: with no picture at the provider any more should delete it', async () => {
  const picture = await pictureOf();

  await renew(() => Promise.resolve(null));
  await keep();

  expect(await stored()).toBeUndefined();
  expect(await filesOf(picture)).toEqual([]);
});

it.each([
  ['a provider that does not answer', () => Promise.reject(new Error('away'))],
  ['a refused address', () => Promise.reject(new DownloadRefused('not_reachable'))],
  ['something that is no picture', () => Promise.resolve(Buffer.from(randomUUID()))],
])('ZUG-01: with %s should keep the picture there is', async (_case, download) => {
  const picture = await pictureOf();

  await renew(download);

  expect(await stored()).toBe(picture);
});

async function identityOf(found: PictureSource | 'none' | 'refused'): Promise<ExternalIdentity> {
  const { issuer, subject } = await server.database
    .selectFrom('account')
    .select(['issuer', 'subject'])
    .where('id', '=', aylin)
    .executeTakeFirstOrThrow();
  const findPicture = () => Promise.resolve(found);
  return { issuer, subject, displayName: 'Aylin Torun', findPicture };
}

it('ZUG-01: with somebody signing in should take over the picture from where it is', async () => {
  const asked: PictureSource[] = [];

  await server.app.get(AccountPictures).follow(await identityOf(source), (from) => {
    asked.push(from);
    return Promise.resolve(pictures.png);
  });

  expect(asked).toEqual([source]);
  expect(await stored()).toBeDefined();
});

it('ZUG-01: with an address nobody has allowed should ask nobody and keep the picture', async () => {
  const picture = await pictureOf();
  const download = vi.fn<() => Promise<Buffer | null>>();

  await server.app.get(AccountPictures).follow(await identityOf('refused'), download);

  expect(download).not.toHaveBeenCalled();
  expect(await stored()).toBe(picture);
});

it('VWC-04 AK1: with the account deleted should delete the picture and its file', async () => {
  const owner = connect(server.databaseUrl);
  const account = randomUUID();
  const { issuer } = await owner
    .selectFrom('account')
    .select('issuer')
    .where('id', '=', aylin)
    .executeTakeFirstOrThrow();
  await owner
    .insertInto('account')
    .values({
      ...{ id: account, organization_id: organization, issuer, subject: account },
      ...{ display_name: 'Kim Beispiel', color: 'ocean', role: 'member', created_at: new Date() },
    })
    .execute();
  const person = { id: account, name: 'Kim Beispiel', color: 'ocean', label: null } as const;
  await server.app
    .get(AccountPictures)
    .renew({ person, organization }, source, () => Promise.resolve(pictures.png));
  const { id } = await owner
    .selectFrom('account_picture')
    .select('id')
    .where('account_id', '=', account)
    .executeTakeFirstOrThrow();

  await owner.deleteFrom('account').where('id', '=', account).execute();
  await owner.destroy();
  await keep();

  expect(await filesOf(id)).toEqual([]);
});

it('ZUG-01: with a list of 500 people should still let the person work', async () => {
  const shown = await repeat(500, () =>
    emil.request('GET', `/api/accounts/${aylin}/picture/${randomUUID()}`),
  );

  const { status } = await emil.request('GET', '/api/me');

  expect(new Set(shown.map((answer) => answer.status))).toEqual(new Set([404]));
  expect(status).toBe(200);
});
