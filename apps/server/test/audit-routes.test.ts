import { pairsOf } from '@zukumi/model';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { linkGuestRoutes } from '../src/identity/link-guest-routes.ts';
import { expectedActions, notRecorded, outcomeOf, recorded, routesOf } from './audit-recorded.ts';
import {
  boardRequests,
  send,
  type BoardRequest,
  type BoardRoute,
} from './support/board-requests.ts';
import { Club } from './support/club.ts';
import { startServer, type TestServer } from './support/server.ts';

it('VWC-01 AK1: with every route that is not only for reading should have decided whether it is recorded', () => {
  const decided = [...Object.keys(recorded), ...Object.values(notRecorded).flat()];

  const changing = Object.keys(linkGuestRoutes).filter((route) => !route.startsWith('GET '));

  // A missing route is a new one. Record what it does, or add it above with the reason why not.
  expect(routesOf(decided)).toEqual(changing.toSorted());
});

describe('on a board', () => {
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

  const changes = pairsOf(boardRequests)
    .filter(([route]) => !route.startsWith('GET '))
    .flatMap(([route, requests]) =>
      [requests].flat().map((request: BoardRequest): [string, BoardRoute, BoardRequest] => {
        const what = request.what === undefined ? '' : ` (${request.what})`;
        return [`${route}${what}`, route, request];
      }),
    );

  it.each(changes)(
    'VWC-01 AK1, AK5: with %s should leave exactly the entries that are asked for',
    async (name, route, request) => {
      const { place, parts } = await club.placeFor('full', request.prepare);
      const { owner, asker, board } = place;
      if (request.inTrash === true) await owner.request('POST', `/api/boards/${board}/trash`);

      const outcome = await outcomeOf(server, () => send(asker, route, request, { place, parts }));

      expect(outcome).toEqual({ isDone: true, actions: expectedActions(name) });
    },
  );
});
