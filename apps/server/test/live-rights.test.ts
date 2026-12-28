import { randomUUID } from 'node:crypto';
import { request as openRequest } from 'node:http';
import {
  can,
  clientMessageSchema,
  type ClientMessage,
  type Id,
  type Presence,
  without,
} from '@zukumi/model';
import type { BoardView } from '@zukumi/model/service';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { note, round, type Parts, type Place } from './support/board-requests.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { Club, isAllowed, withRights, type Demand, type Standing } from './support/club.ts';
import { LiveConnection } from './support/live.ts';
import { hiddenNote } from './support/rounds.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const hidden: Presence = { pointer: null, selection: [], writing: null, moving: null };
const viewAt = (x: number): BoardView => ({ center: { x, y: 0 }, zoom: 1 });

let server: TestServer;
let club: Club;

beforeAll(async () => {
  server = await startServer();
  club = await Club.found(server);
});

beforeEach(async () => {
  await club.signInAgain();
});

afterAll(async () => {
  await server.close();
});

/** Both people on the same board. */
interface Meeting {
  readonly asker: LiveConnection;
  readonly askerId: Id;
  readonly owner: LiveConnection;
  readonly ownerId: Id;
  readonly parts: Parts;
}

interface MessageCase extends Demand {
  readonly what?: string;
  readonly prepare?: (place: Place) => Promise<Parts>;
  /** Sends the message and answers whether it had an effect. */
  readonly works: (meeting: Meeting) => Promise<boolean>;
}

/** Everything that was sent before has been dealt with once the owner has called everybody twice. */
async function settled(meeting: Meeting): Promise<void> {
  const { owner, ownerId } = meeting;
  for (const x of [8_001, 8_002]) {
    owner.send({ type: 'summon', view: viewAt(x) });
    await owner.next('summoned', ({ view }) => view.center.x === x);
  }
  // What people show is collected for a moment before it is sent.
  owner.send({ type: 'presence', presence: { ...hidden, pointer: { x: 8_003, y: 0 } } });
  await pointerOf(meeting, ownerId, 8_003);
}

/** What somebody shows, as the owner knows it. Whoever has just come can show something at once. */
function presenceOf({ owner }: Pick<Meeting, 'owner'>, connection: Id): Presence | undefined {
  const people = [
    ...owner.of('welcome').flatMap((message) => message.people),
    ...owner.of('presence').flatMap(({ joined, changed }) => [...joined, ...changed]),
  ];
  return people.findLast((person) => person.connection === connection)?.presence;
}

/** Since when somebody has the hand up. */
function handOf(meeting: Meeting, connection: Id): string | null {
  return presenceOf(meeting, connection)?.handRaisedAt ?? null;
}

function pointerOf(meeting: Meeting, connection: Id, x: number): Promise<true> {
  return meeting.owner.until(
    'a pointer',
    () => presenceOf(meeting, connection)?.pointer?.x === x || undefined,
  );
}

/** Shows something together with the pointer, and tells what has arrived. */
async function shownBy(meeting: Meeting, shown: Partial<Presence>): Promise<Presence | undefined> {
  const presence = { ...hidden, pointer: { x: 4, y: 2 }, ...shown };
  meeting.asker.send({ type: 'presence', presence });
  await pointerOf(meeting, meeting.askerId, 4);
  return presenceOf(meeting, meeting.askerId);
}

/**
 * Whether the change was made. Every other answer than a missing right proves nothing about rights. With
 * the right to edit, only what is protected can still be missing.
 */
async function isAccepted(
  { asker }: Meeting,
  ...operations: Parameters<typeof transaction>
): Promise<boolean> {
  const change = transaction(...operations);
  asker.send({ type: 'transactions', transactions: [change] });
  const { results } = await asker.next('results');
  const { right } = await asker.next('welcome');
  const reason = can(right, 'edit_objects') ? 'protected' : 'forbidden';
  const isMade = results[0]?.status === 'accepted';
  const expected = isMade ? { status: 'accepted' } : { status: 'rejected', reason };
  expect(results).toMatchObject([{ transaction: change.id, ...expected }]);
  return isMade;
}

const moderate = { needs: 'edit', notFor: ['guest', 'visit'] } as const;

/** Every message of the browser. */
const messages: Readonly<Record<ClientMessage['type'], MessageCase | readonly MessageCase[]>> = {
  hello: {
    needs: 'view',
    // Both have said hello before they meet.
    works: ({ asker }) => Promise.resolve(asker.of('catch_up').length === 1),
  },
  transactions: [
    {
      ...{ what: 'that add a note', needs: 'edit' },
      works: (meeting) => isAccepted(meeting, newNote(randomUUID())),
    },
    {
      ...{ what: 'that protect a note', needs: 'full', prepare: note },
      works: (meeting) => {
        const object = meeting.parts['object'] ?? '';
        return isAccepted(meeting, { op: 'set', object, props: { protected: true } });
      },
    },
  ],
  presence: [
    {
      ...{ what: 'with a pointer', needs: 'view' },
      works: async (meeting) => (await shownBy(meeting, {})) !== undefined,
    },
    {
      ...{ what: 'with an object being moved', needs: 'edit', prepare: note },
      works: async (meeting) => {
        const moving = { objects: [meeting.parts['object'] ?? ''], dx: 900, dy: 0 };
        return (await shownBy(meeting, { moving }))?.moving?.dx === 900;
      },
    },
    {
      ...{ what: 'with a text being written', needs: 'edit', prepare: note },
      works: async (meeting) => {
        const writing = meeting.parts['object'] ?? '';
        return (await shownBy(meeting, { writing }))?.writing === writing;
      },
    },
  ],
  hand: {
    needs: 'view',
    works: async (meeting) => {
      meeting.asker.send({ type: 'hand', isRaised: true });
      await meeting.owner.until(
        'a raised hand',
        () => handOf(meeting, meeting.askerId) ?? undefined,
      );
      return true;
    },
  },
  reaction: {
    needs: 'view',
    works: async ({ asker, askerId, owner }) => {
      asker.send({ type: 'reaction', emoji: 'heart' });
      await owner.next('reaction', ({ connection }) => connection === askerId);
      return true;
    },
  },
  summon: {
    ...moderate,
    works: async (meeting) => {
      meeting.asker.send({ type: 'summon', view: viewAt(7) });
      await settled(meeting);
      return meeting.owner.of('summoned').some(({ view }) => view.center.x === 7);
    },
  },
  lower_hand: {
    ...moderate,
    works: async (meeting) => {
      const { asker, owner, ownerId } = meeting;
      owner.send({ type: 'hand', isRaised: true });
      await owner.until('the own hand', () => handOf(meeting, ownerId) ?? undefined);
      asker.send({ type: 'lower_hand', connection: ownerId });
      await settled(meeting);
      return handOf(meeting, ownerId) === null;
    },
  },
  hidden_note: {
    ...{ needs: 'edit', notFor: ['visit'], prepare: round },
    works: async ({ asker, parts }) => {
      const draft = hiddenNote(parts['round'] ?? '');
      asker.send({ type: 'hidden_note', note: draft });
      const { results } = await asker.next('hidden_results');
      const isSaved = results[0]?.status === 'saved';
      const { id, version } = draft;
      expect(results).toMatchObject([{ id, version, status: isSaved ? 'saved' : 'forbidden' }]);
      return isSaved;
    },
  },
};

const everyMessage = Object.entries(messages).flatMap(([type, cases]) =>
  [cases].flat().map((message: MessageCase) => {
    const { what } = message;
    return [what === undefined ? type : `${type} ${what}`, message] as const;
  }),
);

/** Lets both meet on a new board and sends the message. */
async function worksFor(standing: Standing, message: MessageCase): Promise<boolean> {
  const { place, parts } = await club.placeFor(standing, message.prepare);
  const owner = await LiveConnection.join(place.owner, place.board);
  const asker = await LiveConnection.join(place.asker, place.board);
  const [{ connection: ownerId }, { connection: askerId }] = await Promise.all([
    owner.next('welcome'),
    asker.next('welcome'),
  ]);
  const works = await message.works({ asker, askerId, owner, ownerId, parts });
  for (const { socket } of [owner, asker]) socket.terminate();
  await Promise.all([owner.closed, asker.closed]);
  return works;
}

/** The whole answer to somebody who may not open a connection, without what always differs. */
function refusalOf(client: Client, board: Id): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = openRequest(new URL(`/api/boards/${board}/live`, client.url), {
      headers: {
        ...{ connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13' },
        'sec-websocket-key': Buffer.from(randomUUID().slice(0, 16)).toString('base64'),
        ...{ cookie: client.cookie, origin: new URL(client.url).origin },
      },
    });
    request.on('error', reject);
    request.on('upgrade', (...[, socket]) => {
      socket.destroy();
      reject(new Error('The connection was opened'));
    });
    request.on('response', (response) => {
      const headers = without(response.headers, 'x-request-id');
      response.resume();
      response.on('end', () => {
        resolve({ status: response.statusCode, headers });
      });
    });
    request.end();
  });
}

it('ZUG-10 AK2: with every message of the browser should find a case in the table', () => {
  const types = clientMessageSchema.options.map(({ shape }) => shape.type.value);

  expect(Object.keys(messages).toSorted()).toEqual(types.toSorted());
});

// Every message needs an open connection, so nobody without access gets to send one.
it.each([
  ['ZUG-10 AK2', 'no access', 'none'],
  ['ZUG-10 AK5', 'the administration before a reason', 'before'],
] as const)(
  '%s: with %s should refuse a connection as if there was no board',
  async (...[, , standing]) => {
    const { place } = await club.placeFor(standing);

    const refusal = await refusalOf(place.asker, place.board);

    expect(refusal).toMatchObject({ status: 404 });
    expect(refusal).toEqual(await refusalOf(place.asker, randomUUID()));
  },
);

it.each(everyMessage)(
  'ZUG-11 AK1: with each right should follow the table for %s',
  async (...[, message]) => {
    const outcomes = [];
    for (const standing of withRights) {
      outcomes.push([standing, await worksFor(standing, message)]);
    }

    expect(outcomes).toEqual(
      withRights.map((standing) => [standing, isAllowed(standing, message)]),
    );
  },
);

it.each(everyMessage)(
  'ZUG-10 AK5: with the administration after a reason should follow the table for %s',
  async (...[, message]) => {
    expect(await worksFor('visit', message)).toBe(isAllowed('visit', message));
  },
);

it('ZUG-11 AK1: with the right to edit lost in the middle of a drag should show nothing of it any more', async () => {
  const { place, parts } = await club.placeFor('edit', note);
  const owner = await LiveConnection.join(place.owner, place.board);
  const asker = await LiveConnection.join(place.asker, place.board);
  const { connection } = await asker.next('welcome');
  const object = parts['object'] ?? '';
  const pointer = { x: 4, y: 2 };
  const moving = { objects: [object], dx: 900, dy: 0 };
  const presence = { pointer, selection: [object], writing: object, moving };
  asker.send({ type: 'presence', presence });
  await owner.until('the drag', () => presenceOf({ owner }, connection)?.moving ?? undefined);

  await place.owner.share(place.board, accountOf('emil'), 'view');

  await owner.until(
    'the end of the drag',
    () => presenceOf({ owner }, connection)?.moving === null || undefined,
  );
  for (const { socket } of [owner, asker]) socket.terminate();
  expect(presenceOf({ owner }, connection)).toEqual({ ...presence, writing: null, moving: null });
});

it('ZUG-11 AK1: with a guest named to moderate should let them call everybody', async () => {
  const board = await club.createBoard();
  await club.owner.share(board, accountOf('lotte'), 'edit');
  await club.owner.request('PUT', `/api/boards/${board}/workshop/facilitators`, {
    body: { mode: 'editors', named: [accountOf('lotte')] },
  });
  const guest = await LiveConnection.join(await server.signIn('lotte'), board);

  guest.send({ type: 'summon', view: viewAt(7) });

  const { by } = await guest.next('summoned');
  guest.socket.terminate();
  expect(by.id).toBe(accountOf('lotte'));
});
