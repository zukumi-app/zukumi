import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import {
  boardRequests,
  frame,
  note,
  round,
  send,
  type BoardRoute,
  type Parts,
  type Place,
  type PlainAnswer,
} from './support/board-requests.ts';
import { Club } from './support/club.ts';
import { countWaiting } from './support/locks.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';
import { saying, startThread } from './support/talk.ts';

let server: TestServer;
let club: Club;

beforeAll(async () => {
  server = await startServer();
  club = await Club.found(server);
});

beforeEach(async () => {
  await club.signInAgain();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await server.close();
});

async function threadOnNote(place: Place): Promise<Parts> {
  const { object } = await note(place);
  const { id: thread } = await startThread(place.owner, place.board, saying('Agreed'), {
    type: 'object',
    object,
  });
  return { thread };
}

function ask(route: BoardRoute, place: Place, parts: Parts): Promise<PlainAnswer> {
  const [request] = [boardRequests[route]].flat();
  if (request === undefined) throw new Error('There is no request for this route');
  return send(place.asker, route, request, { place, parts });
}

async function withdrawRight({ owner, board }: Place): Promise<void> {
  const path = `/api/boards/${board}/access/${accountOf('emil')}`;
  const { status } = await owner.request('DELETE', path);
  if (status !== 204) throw new Error(`Withdrawing the right failed with ${String(status)}`);
}

/** Does something right after the next request has read the board. */
function afterReading(act: () => Promise<void>): void {
  const documents = server.app.get(Documents);
  const read = documents.read.bind(documents);
  vi.spyOn(documents, 'read').mockImplementationOnce(async (...given) => {
    const contents = await read(...given);
    await act();
    return contents;
  });
}

/** The same for requests that only ask whether something is there. */
function afterFinding(act: () => Promise<void>): void {
  const documents = server.app.get(Documents);
  const find = documents.existing.bind(documents);
  vi.spyOn(documents, 'existing').mockImplementationOnce(async (...given) => {
    const found = await find(...given);
    await act();
    return found;
  });
}

const readingFirst: [BoardRoute, (place: Place) => Promise<Parts>, typeof afterReading][] = [
  ['PUT /api/boards/:board/comments/:thread/read', threadOnNote, afterFinding],
  ['PUT /api/boards/:board/workshop/presenter-notes/:frame', frame, afterReading],
  ['POST /api/boards/:board/reports', note, afterReading],
];

it.each(readingFirst)(
  'ZUG-10 AK3: with the right withdrawn while the board is read should answer %s as if there was no board',
  async (route, prepare, afterwards) => {
    const { place, parts } = await club.placeFor('edit', prepare);
    const withdraw = vi.fn(() => withdrawRight(place));
    afterwards(withdraw);

    const { status } = await ask(route, place, parts);

    expect(withdraw).toHaveBeenCalledOnce();
    expect(status).toBe(404);
  },
);

const waitingForRound: BoardRoute[] = [
  'PUT /api/boards/:board/rounds/:round/done',
  'DELETE /api/boards/:board/rounds/:round/done',
];

it.each(waitingForRound)(
  'ZUG-10 AK3: with the right withdrawn while it waits for the round should answer %s as if there was no board',
  async (route) => {
    const { place, parts } = await club.placeFor('edit', round);

    // Wrapped, because the transaction would wait for the answer itself.
    const { late } = await server.database.transaction().execute(async (lock) => {
      const { round: id = '' } = parts;
      await lock.selectFrom('round').select('id').where('id', '=', id).forUpdate().execute();
      const answer = ask(route, place, parts);
      await vi.waitUntil(async () => (await countWaiting(lock)) === 1, 10_000);
      await withdrawRight(place);
      return { late: answer };
    });

    const { status } = await late;
    expect(status).toBe(404);
  },
);
