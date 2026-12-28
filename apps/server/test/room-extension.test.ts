import { randomUUID } from 'node:crypto';
import type { ClientMessage, Id, Presence } from '@zukumi/model';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import type { Connection } from '../src/live/connection.ts';
import { LiveBoards } from '../src/live/live-boards.ts';
import type { ExtendedRoom, RoomExtension } from '../src/live/room-extension.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const patience = { timeout: 10_000, interval: 10 };
const pointer = { x: 3, y: 4 };

/** Notes what a room tells its extension. */
class Recorder implements RoomExtension {
  readonly accepts = [];
  readonly calls: string[] = [];
  readonly workshopVersions: number[] = [];
  /** What a comparison waits for. */
  obstacle: Promise<undefined> = Promise.resolve(undefined);

  readonly room: ExtendedRoom;

  constructor(room: ExtendedRoom) {
    this.room = room;
  }

  greeted({ phase }: Connection): Promise<void> {
    this.calls.push(`greeted while ${phase}`);
    return Promise.resolve();
  }
  receive(...[, { type }]: [Connection, ClientMessage]): Promise<void> {
    this.calls.push(`received ${type}`);
    return Promise.resolve();
  }
  hint({ type }: { type: string }): void {
    this.calls.push(`hint ${type}`);
  }
  async compare({ workshopVersion }: { workshopVersion: number }): Promise<void> {
    this.workshopVersions.push(workshopVersion);
    await this.obstacle;
  }
  rightChanged({ right }: Connection): void {
    this.calls.push(`right ${right}`);
  }
  left(): void {
    this.calls.push('left');
  }
  close(): void {
    this.calls.push('closed');
  }
}

const recorders = new Map<Id, Recorder[]>();
let first: TestServer;
let second: TestServer;
let aylin: Client;
let jonas: Client;
let opened: LiveConnection[] = [];

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  for (const { app } of [first, second]) {
    app.get(LiveBoards).extendWith((room) => {
      const recorder = new Recorder(room);
      recorders.set(room.board, [...(recorders.get(room.board) ?? []), recorder]);
      return recorder;
    });
  }
  [aylin, jonas] = await Promise.all([first.signIn('aylin'), second.signIn('jonas')]);
});

afterEach(async () => {
  for (const { socket } of opened) socket.terminate();
  await Promise.all(opened.map(({ closed }) => closed));
  opened = [];
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

/** Aylin on the first instance and Jonas on the second, with what their rooms tell. */
async function sharedBoard() {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const here = await join(aylin, board);
  const there = await join(jonas, board);
  const [near, far] = recorders.get(board) ?? [];
  if (near === undefined || far === undefined) throw new Error('A room has no extension');
  return { board, here, there, near, far };
}

it('with somebody greeted should tell the extension once they get every entry', async () => {
  const { near } = await sharedBoard();

  await vi.waitUntil(() => near.calls.length > 0, patience);

  expect(near.calls).toContain('greeted while live');
});

it('with a right changed should tell the extension of the room the person is in', async () => {
  const { board, near, far } = await sharedBoard();

  await aylin.share(board, accountOf('jonas'), 'comment');

  await vi.waitUntil(() => far.calls.includes('right comment'), patience);
  expect(near.calls).not.toContain('right comment');
});

it('with a hint from another instance should pass it on', async () => {
  const { near, far } = await sharedBoard();

  near.room.publish({ type: 'workshop', version: 1 });

  await vi.waitUntil(() => far.calls.includes('hint workshop'), patience);
});

it('with the number of the workshop raised should show it without any hint', async () => {
  const { board, near } = await sharedBoard();

  await first.database
    .updateTable('board')
    .set({ workshop_version: 7 })
    .where('id', '=', board)
    .execute();

  await vi.waitUntil(() => near.workshopVersions.includes(7), patience);
});

it('with one board that takes long to compare should go on comparing the others', async () => {
  const [slow, other] = [await sharedBoard(), await sharedBoard()];
  const obstacle = Promise.withResolvers<undefined>();
  slow.near.obstacle = obstacle.promise;
  const before = slow.near.workshopVersions.length;
  await vi.waitUntil(() => slow.near.workshopVersions.length > before, patience);

  await first.database
    .updateTable('board')
    .set({ workshop_version: 7 })
    .where('id', 'in', [slow.board, other.board])
    .execute();

  await vi.waitUntil(() => other.near.workshopVersions.includes(7), patience);
  expect(slow.near.workshopVersions).not.toContain(7);
  obstacle.resolve(undefined);
});

it('with the last person gone should end the extension', async () => {
  const { here, near } = await sharedBoard();

  here.socket.close();

  await vi.waitUntil(() => near.calls.includes('closed'), patience);
  expect(near.calls.filter((call) => call === 'left')).toHaveLength(1);
});

it('WRK-04 AK5: with a quiet room should send no movement to anybody on any instance', async () => {
  const { here, there, near } = await sharedBoard();
  const shown: Presence = { pointer, selection: [randomUUID()], writing: null, moving: null };
  near.room.setQuiet(true);
  here.send({ type: 'presence', presence: shown });
  // Whoever comes later proves that the movement would have arrived by now.
  const late = await join(aylin, near.room.board);

  await Promise.all(
    [here, there].map(async (observer) => {
      const { connection } = await late.next('welcome');
      await observer.next('presence', ({ joined }) =>
        joined.some((person) => person.connection === connection),
      );
    }),
  );

  const everything = JSON.stringify([here, there, late].map(({ messages }) => messages));
  expect(everything).not.toContain(JSON.stringify(pointer));
});

it('with a broadcast should reach everybody of this instance only', async () => {
  const { here, there, near } = await sharedBoard();

  near.room.broadcast({ type: 'changed', area: 'board' });

  await here.next('changed');
  expect(there.of('changed')).toEqual([]);
});

it('with the numbers of a board should include the one of its workshop', async () => {
  const board = await aylin.createBoard();

  const numbers = await first.app.get(Documents).numbersOf([board]);

  expect(numbers.get(board)).toMatchObject({ workshopVersion: 0 });
});
