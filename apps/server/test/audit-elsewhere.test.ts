import { describe, expect, it } from 'vitest';
import { linkGuestRoutes } from '../src/identity/link-guest-routes.ts';
import { requests } from './audit-elsewhere-requests.ts';
import { prepareTests, server } from './audit-elsewhere-setup.ts';
import { expectedActions, outcomeOf, routesOf } from './audit-recorded.ts';
import { boardRequests, isBoardRoute } from './support/board-requests.ts';

describe('elsewhere', () => {
  prepareTests();

  it('VWC-01 AK1: with every route beside the boards should find a request for it', () => {
    const others = Object.keys(linkGuestRoutes).filter(
      (route) => !route.startsWith('GET ') && !(isBoardRoute(route) && route in boardRequests),
    );

    expect(routesOf(Object.keys(requests))).toEqual(others.toSorted());
  });

  it.each(Object.entries(requests))(
    'VWC-01 AK1, AK5: with %s should leave exactly the entries that are asked for',
    async (route, prepare) => {
      const ask = await prepare();

      const outcome = await outcomeOf(server, ask);

      expect(outcome).toEqual({ isDone: true, actions: expectedActions(route) });
    },
  );
});
