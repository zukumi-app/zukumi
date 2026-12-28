import { randomUUID } from 'node:crypto';
import { boardDocumentSchema, type Id } from '@zukumi/model';
import {
  boardUsageSchema,
  organizationUsageSchema,
  type OrganizationPatch,
} from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { pictures } from './support/pictures.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const mebibyte = 1024 * 1024;
let server: TestServer;
/** Owner of the organization, but not of the boards. */
let mira: Client;
let aylin: Client;

beforeEach(async () => {
  server = await startServer();
  [mira, aylin] = await Promise.all([server.signIn('mira'), server.signIn('aylin')]);
});

afterEach(async () => {
  await server.close();
});

async function upload(board: Id, id: string = randomUUID()): Promise<number> {
  const response = await fetch(`${server.url}/api/boards/${board}/media/${id}`, {
    method: 'PUT',
    headers: { cookie: aylin.cookie, origin: server.url, 'content-type': 'image/png' },
    body: new Uint8Array(pictures.png),
  });
  await response.arrayBuffer();
  return response.status;
}

/** Pretends that pictures of this size are on the board. */
async function fill(board: Id, bytes: number): Promise<void> {
  await server.database
    .insertInto('media')
    .values({
      id: randomUUID(),
      board_id: board,
      type: 'image/png',
      width: 1,
      height: 1,
      bytes,
      sha256: Buffer.alloc(32),
      created_at: new Date(),
    })
    .execute();
}

async function limit(quotas: NonNullable<OrganizationPatch['quotas']>): Promise<void> {
  const { status } = await mira.request('PATCH', '/api/organization', {
    headers: { 'if-match': '"0"' },
    body: { quotas },
  });
  if (status !== 200) throw new Error(`Limiting failed with ${String(status)}`);
}

async function usedBytes(): Promise<number> {
  const { megabytes } = await mira.get('/api/organization/usage', organizationUsageSchema);
  return Math.round(megabytes.used * mebibyte);
}

/** Size of the test picture as the server stores it. */
async function storedSize(): Promise<number> {
  await upload(await aylin.createBoard());
  return usedBytes();
}

it('VWC-06 AK1: with a lower limit for boards should refuse pictures beyond it', async () => {
  await limit({ boardMegabytes: 1 });
  const [full, other] = [await aylin.createBoard(), await aylin.createBoard()];
  await fill(full, mebibyte);

  const statuses = [await upload(full), await upload(other)];

  expect(statuses).toEqual([507, 201]);
});

it('VWC-06 AK1: with the organization full should refuse pictures on every board', async () => {
  await limit({ organizationMegabytes: 1 });
  await fill(await aylin.createBoard(), mebibyte);

  const status = await upload(await aylin.createBoard());

  expect(status).toBe(507);
});

it('VWC-06 AK1: with the organization full should still show and repeat pictures', async () => {
  const board = await aylin.createBoard();
  const picture = randomUUID();
  await upload(board, picture);
  await limit({ organizationMegabytes: 1 });
  await fill(board, mebibyte);

  const repeated = await upload(board, picture);

  const shown = await fetch(`${server.url}/api/boards/${board}/media/${picture}`, {
    headers: { cookie: aylin.cookie },
  });
  // An answer nobody reads would keep the server from ending.
  await shown.arrayBuffer();
  expect([repeated, shown.status]).toEqual([201, 200]);
});

it('VWC-06 AK1: with no space left for pictures should still let people read, change and delete', async () => {
  const board = await aylin.createBoard();
  await limit({ boardMegabytes: 1, organizationMegabytes: 1 });
  await fill(board, mebibyte);
  const [kept, deleted] = [randomUUID(), randomUUID()];
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);

  const results = await copy.submit(accountOf('aylin'), [
    transaction(newNote(kept), newNote(deleted)),
    transaction({ op: 'set', object: kept, props: { x: 40 } }),
    transaction({ op: 'delete', object: deleted }),
  ]);

  leave();
  const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
  expect(results.map(({ status }) => status)).toEqual(['accepted', 'accepted', 'accepted']);
  expect(objects).toMatchObject([{ id: kept, props: { x: 40 } }]);
});

it('VWC-06 AK1: with uploads on two boards at once should exceed the limit by one each at most', async () => {
  const size = await storedSize();
  const boards = [await aylin.createBoard(), await aylin.createBoard()];
  await limit({ organizationMegabytes: 1 });
  // Leaves room for exactly one more picture.
  await fill(await aylin.createBoard(), mebibyte - 2 * size);

  await Promise.all(boards.map((board) => upload(board)));

  const afterwards = await upload(await aylin.createBoard());
  expect(await usedBytes()).toBeGreaterThanOrEqual(mebibyte);
  expect(await usedBytes()).toBeLessThanOrEqual(mebibyte + size);
  expect(afterwards).toBe(507);
});

it.each([
  [0.5, 'free'],
  [0.8, 'nearly_full'],
  [1, 'full'],
] as const)(
  'VWC-06 AK1: with a share of %s of the space used should call it %s',
  async (share, level) => {
    const board = await aylin.createBoard();
    await limit({ organizationMegabytes: 10, boardMegabytes: 20 });
    await fill(board, share * 10 * mebibyte);

    const usage = await aylin.get(`/api/boards/${board}/usage`, boardUsageSchema);

    expect(usage).toEqual({
      objects: { used: 0, limit: 20_000 },
      megabytes: { used: share * 10, limit: 20 },
      organization: level,
    });
  },
);

it.each(['edit', 'view'] as const)(
  'VWC-06 AK1: with only the right "%s" should not tell how full the board is',
  async (right) => {
    const board = await aylin.createBoard();
    await aylin.share(board, accountOf('emil'), right);
    const emil = await server.signIn('emil');

    const { status } = await emil.request('GET', `/api/boards/${board}/usage`);

    expect(status).toBe(403);
  },
);

it('VWC-06 AK1: with an ordinary member should not tell how full the organization is', async () => {
  const { status } = await aylin.request('GET', '/api/organization/usage');

  expect(status).toBe(403);
});
