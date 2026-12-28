import type { Id } from '@zukumi/model';
import { boardDetailsSchema, type LinkRight } from '@zukumi/model/service';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Client } from './support/client.ts';
import { acceptLink, createLink, inTime, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;
let server: TestServer;
let aylin: Client;

beforeAll(async () => {
  server = await startServer();
  aylin = await server.signIn('aylin');
});

afterAll(async () => {
  await server.close();
});

async function guestOn(board: Id, right: LinkRight): Promise<Client> {
  const { token } = await createLink(aylin, board, right);
  return joinedGuest(server.url, token);
}

async function openForEditing(board: Id): Promise<void> {
  const { status } = await aylin.request('PATCH', `/api/boards/${board}/workshop`, {
    body: { isOpenForEditing: true },
  });
  if (status >= 300) throw new Error(`Opening failed with ${String(status)}`);
}

it.each([
  ['comment', 'edit'],
  ['view', 'view'],
] as const)(
  'WRK-04 AK10: with a workshop open for editing should give a guest with the right to %s the right to %s',
  async (right, expected) => {
    const board = await aylin.createBoard();
    const guest = await guestOn(board, right);
    await openForEditing(board);

    const details = await guest.get(`/api/boards/${board}`, boardDetailsSchema);

    expect(details.right).toBe(expected);
  },
);

it('WRK-04 AK10: with a link and an open workshop both ending should tell the lower right', async () => {
  const own = await startServer({ databaseUrl: server.databaseUrl });
  const jonas = await own.signIn('jonas');
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'comment');
  const { token } = await createLink(aylin, board, 'edit', inTime(2 * hourMs));
  await acceptLink(jonas, token);
  await openForEditing(board);
  await server.database
    .updateTable('workshop')
    .set({ open_until: new Date(Date.now() + hourMs) })
    .where('board_id', '=', board)
    .execute();
  const connection = await LiveConnection.join(jonas, board);

  own.advanceTime(2 * hourMs);

  const { right } = await connection.next('access');
  await own.close();
  expect(right).toBe('comment');
});

it('WRK-04 AK10: with a day gone by should take the right to edit back on the open board', async () => {
  const own = await startServer({ databaseUrl: server.databaseUrl });
  const board = await aylin.createBoard();
  const guest = await guestOn(board, 'comment');
  await openForEditing(board);
  guest.url = own.url;
  const connection = await LiveConnection.join(guest, board);

  own.advanceTime(dayMs);

  const { right } = await connection.next('access');
  await own.close();
  expect(right).toBe('comment');
});
