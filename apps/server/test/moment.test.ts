import type { Id, PresentPerson } from '@zukumi/model';
import type { ReactionEmoji } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { ExtendedRoom } from '../src/live/room-extension.ts';
import { LiveBoards } from '../src/live/live-boards.ts';
import { Moderation } from '../src/workshop/moderation.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const patience = { timeout: 10_000, interval: 20 };
const rooms = new Map<Id, ExtendedRoom[]>();
let first: TestServer;
let second: TestServer;
/** Owns the boards. */
let aylin: Client;
/** May only view, on the second instance. */
let emil: Client;
let opened: LiveConnection[] = [];

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  for (const { app } of [first, second]) {
    app.get(LiveBoards).extendWith((room) => {
      rooms.set(room.board, [...(rooms.get(room.board) ?? []), room]);
      return {
        accepts: [],
        greeted: () => Promise.resolve(),
        receive: () => Promise.resolve(),
        hint: vi.fn<() => void>(),
        compare: () => Promise.resolve(),
        rightChanged: vi.fn<() => void>(),
        left: vi.fn<() => void>(),
        close: vi.fn<() => void>(),
      };
    });
  }
  [aylin, emil] = await Promise.all([first.signIn('aylin'), second.signIn('emil')]);
});

afterEach(async () => {
  for (const { socket } of opened) socket.terminate();
  await Promise.all(opened.map(({ closed }) => closed));
  opened = [];
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

/** The owner on the first instance and a viewer on the second. */
async function openBoard() {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'view');
  const owner = await LiveConnection.join(aylin, board);
  const viewer = await LiveConnection.join(emil, board);
  opened.push(owner, viewer);
  const [{ connection: ownerId }, { connection: viewerId }] = await Promise.all([
    owner.next('welcome'),
    viewer.next('welcome'),
  ]);
  return { board, owner, viewer, ownerId, viewerId };
}

/** Since when somebody has the hand up, as the observer knows it. */
function handOf(observer: LiveConnection, connection: Id): string | null {
  const people: Pick<PresentPerson, 'connection' | 'presence'>[] = [
    ...observer.of('welcome').flatMap((message) => message.people),
    ...observer.of('presence').flatMap(({ joined, changed }) => [...joined, ...changed]),
  ];
  const last = people.findLast((person) => person.connection === connection);
  return last?.presence.handRaisedAt ?? null;
}

function react(connection: LiveConnection, emoji: ReactionEmoji): void {
  connection.send({ type: 'reaction', emoji });
}

it('ZUS-09 AK3: with a hand raised should show everybody since when', async () => {
  const { owner, viewer, viewerId } = await openBoard();

  viewer.send({ type: 'hand', isRaised: true });

  await vi.waitUntil(() => handOf(owner, viewerId) !== null, patience);
  await vi.waitUntil(() => handOf(viewer, viewerId) !== null, patience);
  expect(handOf(owner, viewerId)).toBe(handOf(viewer, viewerId));
});

it('ZUS-09 AK3: with a hand raised twice should keep the place in the order', async () => {
  const { owner, viewer, viewerId } = await openBoard();
  viewer.send({ type: 'hand', isRaised: true });
  await vi.waitUntil(() => handOf(owner, viewerId) !== null, patience);
  const raisedAt = handOf(owner, viewerId);
  second.advanceTime(1_000);

  viewer.send({ type: 'hand', isRaised: true });

  // A movement afterwards proves that the second one has been handled.
  viewer.send({
    type: 'presence',
    presence: { pointer: { x: 7, y: 7 }, selection: [], writing: null, moving: null },
  });
  await owner.next('presence', ({ changed }) =>
    changed.some(({ presence }) => presence.pointer?.x === 7),
  );
  expect(handOf(owner, viewerId)).toBe(raisedAt);
});

it('ZUG-11 AK1: with somebody who may only view trying to steer should refuse it without asking the database', async () => {
  const { viewer, ownerId } = await openBoard();
  const asked = vi.spyOn(second.app.get(Moderation), 'hasControl');
  viewer.send({ type: 'summon', view: { center: { x: 0, y: 0 }, zoom: 1 } });
  viewer.send({ type: 'lower_hand', connection: ownerId });

  // The messages are handled in their order.
  viewer.send({ type: 'reaction', emoji: 'heart' });
  await viewer.next('reaction');

  expect(asked).not.toHaveBeenCalled();
});

it('ZUS-09 AK3: with whoever moderates lowering a hand should lower it on the other instance', async () => {
  const { owner, viewer, viewerId } = await openBoard();
  viewer.send({ type: 'hand', isRaised: true });
  await vi.waitUntil(() => handOf(owner, viewerId) !== null, patience);

  owner.send({ type: 'lower_hand', connection: viewerId });

  await vi.waitUntil(() => handOf(owner, viewerId) === null, patience);
  await vi.waitUntil(() => handOf(viewer, viewerId) === null, patience);
});

it('ZUS-09 AK3: with somebody else lowering a hand should leave it up', async () => {
  const { owner, viewer, ownerId } = await openBoard();
  owner.send({ type: 'hand', isRaised: true });
  await vi.waitUntil(() => handOf(viewer, ownerId) !== null, patience);

  viewer.send({ type: 'lower_hand', connection: ownerId });

  // A reaction afterwards proves that the message has been handled.
  react(viewer, 'heart');
  await owner.next('reaction');
  expect(handOf(viewer, ownerId)).not.toBeNull();
});

it('ZUS-09 AK1: with a reaction should show everybody where it comes from', async () => {
  const { owner, viewer, viewerId } = await openBoard();

  react(viewer, 'celebrate');

  const messages = await Promise.all([owner.next('reaction'), viewer.next('reaction')]);
  const expected = { type: 'reaction', connection: viewerId, emoji: 'celebrate' };
  expect(messages).toEqual([expected, expected]);
});

it('ZUS-09 AK1: with a flood of reactions should pass on the first one only', async () => {
  const { owner, viewer } = await openBoard();

  for (let count = 0; count < 20; count += 1) react(viewer, 'laugh');

  await owner.next('reaction');
  second.advanceTime(1_000);
  react(viewer, 'idea');
  await owner.next('reaction', ({ emoji }) => emoji === 'idea');
  expect(owner.of('reaction').map(({ emoji }) => emoji)).toEqual(['laugh', 'idea']);
});

it('ZUS-09 AK2, AK3: with a quiet board should name nobody and raise no hand', async () => {
  const { board, owner, viewer, viewerId } = await openBoard();
  for (const room of rooms.get(board) ?? []) room.setQuiet(true);

  viewer.send({ type: 'hand', isRaised: true });
  react(viewer, 'heart');

  const { connection } = await owner.next('reaction');
  expect(connection).toBeNull();
  expect(handOf(owner, viewerId)).toBeNull();
});
