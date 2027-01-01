import { randomUUID } from 'node:crypto';
import {
  accessListSchema,
  accessRequestsSchema,
  notificationPageSchema,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BoardAccess } from '../src/access/board-access.ts';
import type { Client } from './support/client.ts';
import { meetAtLock } from './support/locks.ts';
import { accountOf } from './support/server.ts';
import {
  minute,
  hour,
  day,
  server,
  aylin,
  emil,
  signInBothAgain,
  ask,
  rightOf,
  prepare,
  reset,
} from './support/teams.ts';

beforeEach(prepare);

afterEach(reset);

// Asking for access

it('ZUG-13 AK1: with a board that does not exist should answer the same as with one that does', async () => {
  const board = await aylin.createBoard();

  const answers = await Promise.all(
    [board, randomUUID()].map((asked) =>
      emil.request('POST', '/api/access-requests', { body: { board: asked } }),
    ),
  );

  expect(answers.map(({ status, body }) => [status, body])).toEqual([
    [202, undefined],
    [202, undefined],
  ]);
});

it('ZUG-13 AK2, AK3: with a request repeated should show it once and give access when allowed', async () => {
  const board = await aylin.createBoard();
  await ask(emil, 'POST', '/api/access-requests', { board });
  await ask(emil, 'POST', '/api/access-requests', { board });
  const path = `/api/boards/${board}/access-requests`;
  const { requests } = await aylin.get(path, accessRequestsSchema);

  await ask(aylin, 'POST', `/api/access-requests/${requests[0]?.id ?? ''}/answer`, {
    right: 'comment',
  });

  expect(requests).toMatchObject([{ person: { id: accountOf('emil') } }]);
  expect(await rightOf(emil, board)).toBe('comment');
  expect(await aylin.get(path, accessRequestsSchema)).toEqual({ requests: [] });
});

it('ZUG-13 AK2: with a request should name it in the notification until somebody has answered', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'full');
  await ask(emil, 'POST', '/api/access-requests', { board });
  const jonas = await server.signIn('jonas');
  const told = async () => {
    const { items } = await jonas.get('/api/me/notifications', notificationPageSchema);
    return items.find(({ board: { id } }) => id === board);
  };
  await vi.waitUntil(async () => (await told()) !== undefined);
  const { requests } = await aylin.get(
    `/api/boards/${board}/access-requests`,
    accessRequestsSchema,
  );
  const open = await told();

  await ask(jonas, 'POST', `/api/access-requests/${open?.request ?? ''}/answer`, { right: 'view' });

  expect(open?.request).toBe(requests[0]?.id);
  expect(await rightOf(emil, board)).toBe('view');
  expect(await told()).not.toHaveProperty('request');
});

it('ZUG-13 AK2: with the request declined from the notification should leave the board closed and tell nobody', async () => {
  const board = await aylin.createBoard();
  await ask(emil, 'POST', '/api/access-requests', { board });
  const listed = async (client: Client) =>
    (await client.get('/api/me/notifications', notificationPageSchema)).items.filter(
      (item) => item.board.id === board,
    );
  await vi.waitUntil(async () => (await listed(aylin)).length > 0);
  const [open] = await listed(aylin);

  await ask(aylin, 'POST', `/api/access-requests/${open?.request ?? ''}/answer`, { right: null });

  expect(await rightOf(emil, board)).toBe('404');
  expect((await listed(aylin))[0]).not.toHaveProperty('request');
  expect(await listed(emil)).toEqual([]);
});

it('ZUG-13 AK2: with the right to share lost or access given otherwise should offer no answer any more', async () => {
  const [lost, given] = [await aylin.createBoard(), await aylin.createBoard()];
  const jonas = await server.signIn('jonas');
  for (const board of [lost, given]) {
    await aylin.share(board, accountOf('jonas'), 'full');
    await ask(emil, 'POST', '/api/access-requests', { board });
  }
  const items = async () =>
    (await jonas.get('/api/me/notifications', notificationPageSchema)).items.filter(({ board }) =>
      [lost, given].includes(board.id),
    );
  await vi.waitUntil(async () => (await items()).length === 2);

  await aylin.share(lost, accountOf('jonas'), 'edit');
  await aylin.share(given, accountOf('emil'), 'view');

  expect((await items()).map(({ request }) => request)).toEqual([undefined, undefined]);
});

it('B8: with 20 requests in an hour should refuse more until the hour is over', async () => {
  const board = await aylin.createBoard();
  for (let count = 0; count < 20; count += 1) {
    await ask(emil, 'POST', '/api/access-requests', { board: randomUUID() });
  }

  const during = await emil.request('POST', '/api/access-requests', { body: { board } });

  server.advanceTime(61 * minute);
  const later = await emil.request('POST', '/api/access-requests', { body: { board } });
  expect([during.status, later.status]).toEqual([429, 202]);
});

it('B8: with two requests at once after 19 in an hour should refuse one of them', async () => {
  for (let count = 0; count < 19; count += 1) {
    await ask(emil, 'POST', '/api/access-requests', { board: randomUUID() });
  }
  const askAgain = () =>
    emil.request('POST', '/api/access-requests', { body: { board: randomUUID() } });

  // Counting goes on meanwhile, only adding waits.
  const answers = await meetAtLock(
    server.database,
    (lock) => sql`lock table access_request in share row exclusive mode`.execute(lock),
    askAgain,
    askAgain,
  );

  expect(answers.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([202, 429]);
});

it('ZUG-13 AK2: with a request declined should give nothing, tell the person nothing and be done', async () => {
  const board = await aylin.createBoard();
  await ask(emil, 'POST', '/api/access-requests', { board });
  const path = `/api/boards/${board}/access-requests`;
  const { requests } = await aylin.get(path, accessRequestsSchema);

  await ask(aylin, 'POST', `/api/access-requests/${requests[0]?.id ?? ''}/answer`, { right: null });

  const { items } = await emil.get('/api/me/notifications', notificationPageSchema);
  expect(requests).toHaveLength(1);
  expect(await aylin.get(path, accessRequestsSchema)).toEqual({ requests: [] });
  expect(await rightOf(emil, board)).toBe('404');
  expect(items).toEqual([]);
});

it.each([
  ['no second one later the same day', 23 * hour, 0],
  ['another one the next day', day, 1],
])('ZUG-13 AK3: with a request declined should accept %s', async (...[, passed, open]) => {
  const board = await aylin.createBoard();
  const path = `/api/boards/${board}/access-requests`;
  // A session ends before the day does.
  const passTime = async (milliseconds: number) => {
    server.advanceTime(milliseconds);
    await signInBothAgain();
  };
  // To the start of a day, so that all of it lies ahead.
  await passTime(day - (Date.now() % day));
  await ask(emil, 'POST', '/api/access-requests', { board });
  const { requests } = await aylin.get(path, accessRequestsSchema);
  await ask(aylin, 'POST', `/api/access-requests/${requests[0]?.id ?? ''}/answer`, { right: null });
  await passTime(passed);

  await ask(emil, 'POST', '/api/access-requests', { board });

  const repeated = await aylin.get(path, accessRequestsSchema);
  expect(requests).toHaveLength(1);
  expect(repeated.requests).toHaveLength(open);
});

it.each([
  ['declining and giving access', null, 'edit', '404'],
  ['giving access and declining', 'edit', null, 'edit'],
  ['giving different access', 'view', 'edit', 'view'],
])(
  'ZUG-13 AK2: with two people %s at the same moment should only count the first answer',
  async (_case, one, other, right) => {
    const board = await aylin.createBoard();
    await aylin.share(board, accountOf('jonas'), 'full');
    await ask(emil, 'POST', '/api/access-requests', { board });
    const jonas = await server.signIn('jonas');
    const { requests } = await aylin.get(
      `/api/boards/${board}/access-requests`,
      accessRequestsSchema,
    );
    const path = `/api/access-requests/${requests[0]?.id ?? ''}/answer`;

    const answers = await meetAtLock(
      server.database,
      (transaction) =>
        transaction
          .selectFrom('access_request')
          .select('id')
          .where('board_id', '=', board)
          .forUpdate()
          .execute(),
      () => aylin.request('POST', path, { body: { right: one } }),
      () => jonas.request('POST', path, { body: { right: other } }),
    );

    expect(answers.map(({ status }) => status)).toEqual([204, 404]);
    expect(await rightOf(emil, board)).toBe(right);
  },
);

it.each([
  ['more', 'edit', 'view'],
  ['less', 'view', 'edit'],
])(
  'ZUG-13 AK2: with %s given meanwhile than the answer says should keep that and close the request',
  async (...[, given, answered]) => {
    const board = await aylin.createBoard();
    await ask(emil, 'POST', '/api/access-requests', { board });
    const path = `/api/boards/${board}/access-requests`;
    const { requests } = await aylin.get(path, accessRequestsSchema);
    await aylin.share(board, accountOf('emil'), given);

    const { status } = await aylin.request(
      'POST',
      `/api/access-requests/${requests[0]?.id ?? ''}/answer`,
      { body: { right: answered } },
    );

    const { entries } = await aylin.get(`/api/boards/${board}/access`, accessListSchema);
    const open = await server.database
      .selectFrom('access_request')
      .select('id')
      .where('board_id', '=', board)
      .where('answered_at', 'is', null)
      .execute();
    expect([status, await rightOf(emil, board)]).toEqual([404, given]);
    expect(entries.find(({ person }) => person.id === accountOf('emil'))?.entry).toBe(given);
    expect(open).toEqual([]);
  },
);

it('ZUG-13 AK2: with somebody who may not share should not let them answer', async () => {
  const board = await aylin.createBoard();
  await ask(emil, 'POST', '/api/access-requests', { board });
  const { requests } = await aylin.get(
    `/api/boards/${board}/access-requests`,
    accessRequestsSchema,
  );

  const { status } = await emil.request(
    'POST',
    `/api/access-requests/${requests[0]?.id ?? ''}/answer`,
    { body: { right: 'full' } },
  );

  expect([status, await rightOf(emil, board)]).toEqual([404, '404']);
});

it('ZUG-13 AK2: with the right withdrawn while requests are read should not name who has asked since', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'full');
  const jonas = await server.signIn('jonas');
  const access = server.app.get(BoardAccess);
  const check = access.require.bind(access);
  const withdraw = vi.fn(async () => {
    await ask(aylin, 'DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`);
    await ask(emil, 'POST', '/api/access-requests', { board });
  });
  vi.spyOn(access, 'require').mockImplementationOnce(async (...given) => {
    const right = await check(...given);
    await withdraw();
    return right;
  });
  const path = `/api/boards/${board}/access-requests`;

  const during = await jonas.get(path, accessRequestsSchema);

  expect(withdraw).toHaveBeenCalledOnce();
  expect(during).toEqual({ requests: [] });
  expect((await aylin.get(path, accessRequestsSchema)).requests).toHaveLength(1);
});
