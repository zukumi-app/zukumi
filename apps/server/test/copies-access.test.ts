import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { boardDetailsSchema } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { idIn } from './support/client.ts';
import { meetAtLock } from './support/locks.ts';
import { accountOf } from './support/server.ts';
import {
  aylin,
  boardWithImage,
  choice,
  copy,
  jonas,
  placesAfter,
  prepareTests,
  server,
} from './copies-setup.ts';

prepareTests();

it('BRD-04 AK1: with a repeated request should create one copy only', async () => {
  const board = await aylin.createBoard();
  const key = randomUUID();

  const answers = await Promise.all([1, 2, 3].map(() => copy(aylin, board, key)));

  const ids = answers.map(({ body }) => boardDetailsSchema.parse(body).id);
  expect(new Set(ids).size).toBe(1);
});

it('BRD-04 AK1: with the right to view should copy a board and own the copy', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'view');

  const { status, body } = await copy(jonas, board);

  expect(status).toBe(201);
  expect(boardDetailsSchema.parse(body)).toMatchObject({
    name: 'The copy',
    place: { type: 'personal', owner: { id: accountOf('jonas') } },
    right: 'full',
  });
});

it.each([
  ['view', 403],
  ['comment', 403],
  ['edit', 201],
] as const)(
  'ZUG-11 AK2: with the export limited to editing and the right to %s should answer %i to a copy',
  async (right, expected) => {
    const board = await aylin.createBoard();
    await aylin.share(board, accountOf('jonas'), right);
    await aylin.request('PATCH', `/api/boards/${board}`, {
      headers: { 'if-match': '"1"' },
      body: { exportRight: 'edit' },
    });

    const { status } = await copy(jonas, board);

    expect(status).toBe(expected);
  },
);

it('ZUG-10 AK2: with no access should answer as if there was no board', async () => {
  const board = await aylin.createBoard();

  const { status } = await copy(jonas, board);

  expect(status).toBe(404);
});

it('BRD-04 AK1: with a guest should not copy a board', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('lotte'), 'edit');

  const { status } = await copy(await server.signIn('lotte'), board);

  expect(status).toBe(403);
});

/** Starts something else as soon as the copy is being written, and lets both finish. */
function duringCopy(start: () => ReturnType<typeof copy>, change: () => ReturnType<typeof copy>) {
  return meetAtLock(
    server.database,
    // Every new board refers to the organization.
    (lock) => lock.selectFrom('organization').select('id').forUpdate().execute(),
    start,
    change,
  );
}

async function boardsNamed(name: string): Promise<Id[]> {
  const boards = await server.database
    .selectFrom('board')
    .select('id')
    .where('name', '=', name)
    .execute();
  return boards.map(({ id }) => id);
}

const withdraw = (board: Id) => () =>
  aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('jonas')}`);

const limitExport = (board: Id) => () =>
  aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': '"1"' },
    body: { exportRight: 'edit' },
  });

it.each([
  ['ZUG-10 AK3', 'the access withdrawn', withdraw, 404],
  ['ZUG-11 AK2', 'the export limited to editing', limitExport, 403],
])(
  '%s: with %s while a copy is being made should make none and delete its pictures at once',
  async (id, _case, change, expected) => {
    const { board } = await boardWithImage();
    await aylin.share(board, accountOf('jonas'), 'view');
    const before = await placesAfter(61);
    const name = `Withdrawn ${id}`;

    const [answer, changed] = await duringCopy(
      () => copy(jonas, board, randomUUID(), { ...choice, name }),
      change(board),
    );

    expect(changed.status).toBeLessThan(300);
    expect(answer.status).toBe(expected);
    expect(await boardsNamed(name)).toEqual([]);
    expect((await placesAfter(0)).toSorted()).toEqual(before.toSorted());
  },
);

it('ZUG-10 AK3: with the access withdrawn while copies wait for each other should make none of them', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'view');
  const name = 'Waiting copies';
  const start = () => copy(jonas, board, randomUUID(), { ...choice, name });
  let waiting: ReturnType<typeof copy>[] = [];

  const [first, withdrawn] = await duringCopy(start, async () => {
    waiting = [start(), start()];
    return withdraw(board)();
  });
  const answers = [first, ...(await Promise.all(waiting))];

  expect(withdrawn.status).toBeLessThan(300);
  expect(answers.map(({ status }) => status)).toEqual([404, 404, 404]);
  expect(await boardsNamed(name)).toEqual([]);
});

it('SVE-03 AK2: with only viewing left while a version is being copied should make no copy', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const made = await aylin.request('POST', `/api/boards/${board}/versions`, {
    body: { name: 'First' },
  });
  const version = idIn(made);
  const name = 'Copied version';

  const [answer, lowered] = await duringCopy(
    () => copy(jonas, board, randomUUID(), { ...choice, name, version }),
    () =>
      aylin.request('PUT', `/api/boards/${board}/access/${accountOf('jonas')}`, {
        body: { right: 'view' },
      }),
  );

  expect(lowered.status).toBeLessThan(300);
  expect(answer.status).toBe(403);
  expect(await boardsNamed(name)).toEqual([]);
});
