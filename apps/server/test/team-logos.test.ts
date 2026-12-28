import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Id } from '@zukumi/model';
import {
  boardDetailsSchema,
  boardPageSchema,
  problemSchema,
  searchResultsSchema,
  teamSchema,
  teamsSchema,
  type Team,
} from '@zukumi/model/service';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { connect } from '../src/database/database.ts';
import { BoardFiles } from '../src/keeper/board-files.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { mebibyte } from '../src/media/storage-usage.ts';
import { Client } from './support/client.ts';
import { acceptLink, createLink, joinedGuest } from './support/guests.ts';
import { asKeeper } from './support/keeper.ts';
import { putLogo } from './support/logos.ts';
import { pictures } from './support/pictures.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let server: TestServer;
let aylin: Client;
let emil: Client;
/** Administrator of the organization. */
let jonas: Client;
/** Guest of the organization. */
let lotte: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, emil, jonas, lotte] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('emil'),
    server.signIn('jonas'),
    server.signIn('lotte'),
  ]);
});

afterAll(async () => {
  await server.close();
});

const look = { name: 'Garden', color: 'green', sign: 'leaf' } as const;

async function createTeam(body: object = look): Promise<Team> {
  const answer = await aylin.request('POST', '/api/teams', { body });
  return teamSchema.parse(answer.body);
}

async function teamWithLogo(picture?: Buffer): Promise<Required<Pick<Team, 'id' | 'logo'>>> {
  const { id } = await createTeam();
  const { body } = await putLogo(aylin, id, picture);
  const { logo } = teamSchema.parse(body);
  if (logo === undefined) throw new Error('The team has no logo');
  return { id, logo };
}

async function boardIn(team: Id): Promise<Id> {
  const { body } = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Beds', language: 'en', place: { type: 'team', team, project: null } },
  });
  return boardDetailsSchema.parse(body).id;
}

async function show(
  client: Client,
  team: Id,
  logo: Id,
  headers: Record<string, string> = {},
): Promise<{ response: Response; bytes: Buffer }> {
  const response = await fetch(new URL(`/api/teams/${team}/logo/${logo}`, server.url), {
    headers: { cookie: client.cookie, ...headers },
  });
  return { response, bytes: Buffer.from(await response.arrayBuffer()) };
}

const statusFor = async (client: Client, { id, logo }: { id: Id; logo: Id }): Promise<number> =>
  (await show(client, id, logo)).response.status;

/** Names of the files of a logo, whether a team knows them or not. */
const filesOf = (logo: Id): Promise<string[]> =>
  readdir(join(server.mediaDirectory, logo)).catch(() => []);

/** Lets the keeper do what is due by then. */
async function keepUntil(hours: number): Promise<void> {
  const then = new Date(Date.now() + hours * 60 * 60_000);
  const keeper = connect(asKeeper(server.databaseUrl));
  const files = new BoardFiles(server.mediaDirectory);
  const failures: unknown[] = [];
  for (;;) {
    const executed = await executeNextOrder(keeper, files, then);
    if (executed === null) break;
    failures.push(executed.failure);
  }
  await keeper.destroy();
  expect(failures.filter((failure) => failure !== null)).toEqual([]);
}

it('ZUG-07 AK5: with another icon chosen should show it wherever the team is named', async () => {
  const { id } = await createTeam({ ...look, icon: 'sprout' });
  await boardIn(id);

  const [{ teams }, { items }, found] = await Promise.all([
    aylin.get('/api/teams', teamsSchema),
    aylin.get(`/api/boards?team=${id}`, boardPageSchema),
    aylin.get('/api/search?text=Garden', searchResultsSchema),
  ]);

  expect(teams.find((team) => team.id === id)).toMatchObject({ sign: 'leaf', icon: 'sprout' });
  expect(items[0]?.place).toMatchObject({ team: { sign: 'leaf', icon: 'sprout' } });
  expect(found.teams.find((team) => team.id === id)).toMatchObject({ icon: 'sprout' });
});

it('ZUS-06 AK1: with a tab of the version before changing the sign should show that sign', async () => {
  const { id } = await createTeam({ ...look, icon: 'sprout' });

  const { body } = await aylin.request('PATCH', `/api/teams/${id}`, { body: { sign: 'key' } });

  const team = teamSchema.parse(body);
  expect(team.sign).toBe('key');
  expect(team).not.toHaveProperty('icon');
});

it('ZUG-07 AK5: with only the name changed should keep the icon', async () => {
  const { id } = await createTeam({ ...look, icon: 'letters' });

  const { body } = await aylin.request('PATCH', `/api/teams/${id}`, { body: { name: 'Beds' } });

  expect(body).toMatchObject({ name: 'Beds', icon: 'letters' });
});

it('ZUG-07 AK5: with an icon nobody offers should refuse the team', async () => {
  const { status } = await aylin.request('POST', '/api/teams', {
    body: { ...look, icon: 'rocket' },
  });

  expect(status).toBe(400);
});

it('ZUG-07 AK6: with a wide picture should keep the middle as a square of 128 px without metadata', async () => {
  // Red on both sides, green in the middle.
  const middle = await sharp({
    create: { width: 200, height: 200, channels: 3, background: '#00ff00' },
  })
    .png()
    .toBuffer();
  const wide = await sharp({
    create: { width: 600, height: 200, channels: 3, background: '#ff0000' },
  })
    .composite([{ input: middle, left: 200, top: 0 }])
    .withExif({ IFD0: { Artist: 'Mira' } })
    .png()
    .toBuffer();

  const { id, logo } = await teamWithLogo(wide);

  const { response, bytes } = await show(aylin, id, logo);
  const picture = sharp(bytes);
  const { width, height, exif } = await picture.metadata();
  const { channels } = await picture.stats();
  expect(response.headers.get('content-type')).toBe('image/webp');
  expect([width, height, exif]).toEqual([128, 128, undefined]);
  // Nothing of the red sides is left.
  expect(channels[0]?.mean).toBeLessThan(10);
  expect(channels[1]?.mean).toBeGreaterThan(240);
});

it.each([
  ['a damaged picture', pictures.png.subarray(0, 60), 'image/png', [422, 'invalid_image']],
  [
    'an SVG that claims to be a PNG',
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    'image/png',
    [415, 'unsupported_media_type'],
  ],
  [
    'an SVG',
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    'image/svg+xml',
    [415, 'unsupported_media_type'],
  ],
  [
    'too many bytes',
    // Far more than the limit, so that a lot is still on its way when the answer comes.
    Buffer.concat([pictures.png, Buffer.alloc(20 * mebibyte)]),
    'image/png',
    [413, 'payload_too_large'],
  ],
])(
  'ZUG-07 AK6: with %s should refuse it and keep the old logo',
  async (...[, picture, type, refusal]) => {
    const { id, logo } = await teamWithLogo();

    const { status, body } = await putLogo(aylin, id, picture, type);

    expect([status, problemSchema.parse(body).code]).toEqual(refusal);
    expect(await statusFor(aylin, { id, logo })).toBe(200);
  },
);

it('ZUG-07 AK6: with a member who does not manage the team should refuse to change its logo', async () => {
  const { id, logo } = await teamWithLogo();
  await aylin.request('PUT', `/api/teams/${id}/members/${accountOf('emil')}`, {
    body: { role: 'member' },
  });

  const [put, removed] = await Promise.all([
    putLogo(emil, id),
    emil.request('DELETE', `/api/teams/${id}/logo`),
  ]);

  expect([put.status, removed.status]).toEqual([403, 403]);
  expect(await statusFor(emil, { id, logo })).toBe(200);
});

it('ZUG-07 AK6, AK7: with somebody outside the team should answer to a new logo as if there was no team', async () => {
  const { id } = await createTeam();

  const [real, invented] = await Promise.all([putLogo(emil, id), putLogo(emil, randomUUID())]);

  expect([real.status, invented.status]).toEqual([404, 404]);
});

it('ZUG-07 AK7: with somebody outside the team should not show the logo, but to the administration', async () => {
  const team = await teamWithLogo();

  const statuses = await Promise.all([emil, lotte, jonas].map((client) => statusFor(client, team)));

  expect(statuses).toEqual([404, 404, 200]);
  expect(await statusFor(new Client(server.url), team)).toBe(401);
});

it('ZUG-07 AK7: with a board of the team shared should show the logo until the access ends', async () => {
  const team = await teamWithLogo();
  const board = await boardIn(team.id);
  const { link, token } = await createLink(aylin, board, 'view');
  await acceptLink(emil, token);
  const guest = await joinedGuest(server.url, token);
  const before = await Promise.all([emil, guest].map((client) => statusFor(client, team)));

  await aylin.request('DELETE', `/api/boards/${board}/links/${link.id}`);

  const after = await Promise.all([emil, guest].map((client) => statusFor(client, team)));
  expect(before).toEqual([200, 200]);
  expect(after[0]).toBe(404);
  // With the link, the guest without an account has lost the session as well.
  expect([401, 404]).toContain(after[1]);
});

it('ZUG-07 AK7: with a guest on a board of another team should not show the logo', async () => {
  const team = await teamWithLogo();
  const { id: other } = await createTeam();
  const { token } = await createLink(aylin, await boardIn(other), 'edit');
  const guest = await joinedGuest(server.url, token);

  expect(await statusFor(guest, team)).toBe(404);
});

it('ZUG-07 AK7: with the logo of one team asked for in another should answer as if there was none', async () => {
  const { logo } = await teamWithLogo();
  const { id } = await createTeam();

  expect(await statusFor(aylin, { id, logo })).toBe(404);
});

it('ZUG-07 AK6: with a logo the browser has already should send nothing but still ask', async () => {
  const { id, logo } = await teamWithLogo();
  const { response } = await show(aylin, id, logo);

  const again = await show(aylin, id, logo, {
    'if-none-match': response.headers.get('etag') ?? '',
  });

  expect(response.headers.get('cache-control')).toBe('private, no-cache');
  expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
  expect([again.response.status, again.bytes.length]).toEqual([304, 0]);
});

it('ZUG-07 AK8: with a logo replaced should delete the old file and keep the new one', async () => {
  const { id, logo: old } = await teamWithLogo();
  const { body } = await putLogo(aylin, id, pictures.jpeg, 'image/jpeg');
  const { logo = '' } = teamSchema.parse(body);

  await keepUntil(24);

  expect(logo).not.toBe(old);
  expect(await filesOf(old)).toEqual([]);
  // The order given before the file was there finds the logo in use.
  expect(await filesOf(logo)).toHaveLength(1);
  expect(await statusFor(aylin, { id, logo })).toBe(200);
});

it.each([
  ['its logo removed', (team: Id) => `/api/teams/${team}/logo`],
  ['the team deleted', (team: Id) => `/api/teams/${team}`],
])('ZUG-07 AK8: with %s should delete the file', async (...[, path]) => {
  const { id, logo } = await teamWithLogo();
  const before = await filesOf(logo);

  const { status } = await aylin.request('DELETE', path(id));
  await keepUntil(0);

  expect(status).toBeLessThan(300);
  expect(before).toHaveLength(1);
  expect(await filesOf(logo)).toEqual([]);
});

it('ZUG-07 AK8: with an upload that was broken off after its file should delete the file later', async () => {
  const { id } = await createTeam();
  const before = await readdir(server.mediaDirectory);
  await server.database.schema.alterTable('team_logo').renameTo('team_logo_away').execute();
  const { status } = await putLogo(aylin, id);
  await server.database.schema.alterTable('team_logo_away').renameTo('team_logo').execute();
  const during = await readdir(server.mediaDirectory);

  await keepUntil(24);

  expect(status).toBe(500);
  expect(during.length).toBeGreaterThanOrEqual(before.length);
  expect((await readdir(server.mediaDirectory)).toSorted()).toEqual(before.toSorted());
});

it('ZUG-07 AK8: with the storage of the organization full should take no logo and leave no file', async () => {
  const { id } = await createTeam();
  const board = await aylin.createBoard();
  const files = await readdir(server.mediaDirectory);
  const limitTo = (organization_megabytes: number) =>
    server.database.updateTable('organization').set({ organization_megabytes }).execute();
  await limitTo(1);
  await server.database
    .insertInto('media')
    .values({
      ...{ id: randomUUID(), board_id: board, type: 'image/png', width: 1, height: 1 },
      ...{ bytes: mebibyte, sha256: Buffer.alloc(32), created_at: new Date() },
    })
    .execute();

  const { status, body } = await putLogo(aylin, id);

  await server.database.deleteFrom('media').where('board_id', '=', board).execute();
  await limitTo(20_480);
  expect([status, problemSchema.parse(body).code]).toEqual([507, 'quota_exceeded']);
  expect(await readdir(server.mediaDirectory)).toEqual(files);
});
