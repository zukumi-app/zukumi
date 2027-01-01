import { randomUUID } from 'node:crypto';
import { limits, type Id } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { PresentPeople } from '../src/bus/present-people.ts';
import { repeat } from './support/batches.ts';
import type { Client } from './support/client.ts';
import { createLink, joinedGuest } from './support/guests.ts';
import { LiveConnection } from './support/live.ts';
import { startServer, type TestServer } from './support/server.ts';

const { guestsPerBoard } = limits;
let server: TestServer;
let aylin: Client;
let board: Id;
let token: string;

beforeEach(async () => {
  server = await startServer();
  aylin = await server.signIn('aylin');
  board = await aylin.createBoard();
  ({ token } = await createLink(aylin, board));
});

afterEach(async () => {
  await server.close();
});

/** Joining is possible before anybody is connected, so more guests can have joined than may be here. */
function joinedGuests(count: number): Promise<Client[]> {
  return repeat(count, () => joinedGuest(server.url, token));
}

/** Lets another instance report that all places are taken. */
async function takeAllPlaces(): Promise<void> {
  const present = server.app.get(PresentPeople);
  present.report(
    board,
    randomUUID(),
    Array.from({ length: guestsPerBoard }, () => ({
      id: randomUUID(),
      name: 'Robin',
      color: 'ocean',
      label: 'guest',
    })),
  );
  await vi.waitUntil(async () => (await present.guestsOn(board)).size === guestsPerBoard);
}

it('ZUG-06: with 110 guests opening the board at once should let 100 in and tell the others it is full', async () => {
  const guests = await joinedGuests(guestsPerBoard + 10);

  const connections = await Promise.all(guests.map((guest) => LiveConnection.open(guest, board)));

  await vi.waitUntil(() => {
    const refused = connections.filter((each) => each.of('bye').length > 0);
    // The reason arrives a moment before the end of the connection.
    return (
      refused.length === 10 && refused.every(({ socket }) => socket.readyState === socket.CLOSED)
    );
  });
  const reasons = connections.flatMap((each) => each.of('bye').map(({ reason }) => reason));
  const stillOpen = connections.filter(({ socket }) => socket.readyState === socket.OPEN);
  expect(reasons).toEqual(Array.from({ length: 10 }, () => 'board_full'));
  expect(stillOpen).toHaveLength(guestsPerBoard);
});

it('ZUG-06: with all places taken on another instance should tell a guest that the board is full', async () => {
  const [guest] = await joinedGuests(1);
  if (guest === undefined) throw new Error('Nobody has joined');
  await takeAllPlaces();

  const connection = await LiveConnection.open(guest, board);

  expect(await connection.next('bye')).toMatchObject({ reason: 'board_full', retryAfterMs: null });
});

it('ZUG-06: with all places taken should still let members in', async () => {
  await takeAllPlaces();

  const connection = await LiveConnection.join(aylin, board);

  connection.socket.close();
  expect(connection.of('bye')).toEqual([]);
});

it('ZUG-06: with a guest who is here already should open another tab although the board is full', async () => {
  const guests = await joinedGuests(guestsPerBoard);
  const connections = await repeat(guests.length, async (index) => {
    const guest = guests[index];
    if (guest === undefined) throw new Error('Nobody has joined');
    return LiveConnection.join(guest, board);
  });
  const [first] = guests;
  if (first === undefined) throw new Error('Nobody has joined');

  const another = await LiveConnection.join(first, board);

  for (const { socket } of [...connections, another]) socket.close();
  expect(another.of('bye')).toEqual([]);
});

it('ZUG-06: with one place left and guests arriving at several instances at once should let only one in', async () => {
  const other = await startServer();
  onTestFinished(() => other.close());
  const [here, there] = [server.app.get(PresentPeople), other.app.get(PresentPeople)];
  const taken = Array.from({ length: guestsPerBoard - 1 }, () => randomUUID());
  for (const guest of taken) await here.hasPlaceFor(board, guest);
  const [one, two] = [randomUUID(), randomUUID()];

  const places = await Promise.all([here.hasPlaceFor(board, one), there.hasPlaceFor(board, two)]);

  const [first = ''] = taken;
  expect(places.filter(Boolean)).toHaveLength(1);
  expect(await there.hasPlaceFor(board, first)).toBe(true);
});
