import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import {
  boardVersionSchema,
  versionContentsSchema,
  versionPageSchema,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, textOf, transaction } from './support/changes.ts';
import { accountOf } from './support/server.ts';
import {
  advance,
  automaticVersionsOf,
  aylin,
  jonas,
  keep,
  minuteMs,
  other,
  prepareTests,
  restore,
  server,
  sharedBoard,
  textsOf,
  textsOn,
  versionsOf,
  whileVersionsWait,
  workOn,
  write,
} from './history-setup.ts';

prepareTests();

async function waitingForLock(): Promise<number> {
  const { rows } = await sql`
    select from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'
  `.execute(server.database);
  return rows.length;
}

it('SVE-03 AK1: with changes within ten minutes should make one version of what was before', async () => {
  const board = await sharedBoard();
  await write(board, 'First');
  advance(10 * minuteMs);

  await write(board, 'Second');
  await write(board, 'Third');

  const versions = await automaticVersionsOf(board);
  expect(versions).toMatchObject([{ kind: 'automatic', name: null, by: null }]);
  expect(await textsOf(board, versions[0]?.id ?? '')).toEqual(['First']);
});

it.each([
  ['nine', 1, 9],
  ['ten', 2, 10],
])(
  'SVE-03 AK1: with the next change %s minutes after a version should have %i',
  async (_case, count, minutes) => {
    const board = await sharedBoard();
    await write(board, 'First');
    advance(10 * minuteMs);
    await write(board, 'Second');
    await automaticVersionsOf(board);
    advance(minutes * minuteMs);

    await write(board, 'Third');

    await expect.poll(async () => (await automaticVersionsOf(board)).length).toBe(count);
  },
);

it('SVE-03 AK1: with writing on two instances at once should make one version only', async () => {
  const board = await sharedBoard();
  await write(board, 'First');
  advance(10 * minuteMs);
  const copies = await Promise.all(
    [server, other].map(({ app }) => app.get(Documents).follow(board, () => undefined)),
  );

  await Promise.all(
    copies.map(({ copy }) => copy.submit(accountOf('aylin'), [transaction(newNote(randomUUID()))])),
  );

  for (const { leave } of copies) leave();
  expect(await automaticVersionsOf(board)).toHaveLength(1);
});

it('SVE-03 AK1: with another instance busy just before the ten minutes are over should make the version in time', async () => {
  const board = await sharedBoard();
  await write(board, 'First');
  advance(10 * minuteMs);
  await write(board, 'Second');
  await automaticVersionsOf(board);
  advance(9.5 * minuteMs);
  await workOn(other, board, newNote(randomUUID()));
  advance(0.6 * minuteMs);

  await workOn(other, board, newNote(randomUUID()));

  await expect.poll(async () => (await automaticVersionsOf(board)).length).toBe(2);
});

it('Q-10: with a version that takes long to save should let others write meanwhile', async () => {
  const board = await sharedBoard();
  await write(board, 'First');
  advance(10 * minuteMs);

  const texts = await whileVersionsWait(async () => {
    await write(board, 'Second');
    await write(board, 'Third');
    return textsOn(board);
  });

  expect(texts).toEqual(['First', 'Second', 'Third']);
  expect(await automaticVersionsOf(board)).toHaveLength(1);
});

it('SVE-04 AK4: with something erased while a version is being saved should make none', async () => {
  const board = await sharedBoard();
  await write(board, 'First');
  advance(10 * minuteMs);

  await whileVersionsWait(async () => {
    await write(board, 'Second');
    await expect.poll(waitingForLock).toBe(1);
    // As the keeper does it when it deletes for good.
    await server.database
      .updateTable('board')
      .set({ forgotten_seq: 1 })
      .where('id', '=', board)
      .execute();
  });

  await expect.poll(waitingForLock).toBe(0);
  await whileVersionsWait(() => Promise.resolve());
  expect(await versionsOf(board)).toEqual([]);
});

it('SVE-03 AK1: with the right to edit should keep the board under a name', async () => {
  const board = await sharedBoard();
  await write(board, 'Lamps');

  const { status, body } = await jonas.request('POST', `/api/boards/${board}/versions`, {
    body: { name: ' After the workshop ' },
  });

  const version = boardVersionSchema.parse(body);
  expect(status).toBe(201);
  expect(version).toMatchObject({
    kind: 'named',
    name: 'After the workshop',
    by: { id: accountOf('jonas') },
  });
  expect(await textsOf(board, version.id)).toEqual(['Lamps']);
});

it.each(['view', 'comment'])(
  'SVE-03 AK1: with the right "%s" should show nothing of the past',
  async (right) => {
    const board = await sharedBoard(right);
    const { id } = await keep(board);
    const path = `/api/boards/${board}`;

    const answers = [
      await jonas.request('GET', `${path}/versions`),
      await jonas.request('POST', `${path}/versions`, { body: { name: 'Mine' } }),
      await jonas.request('GET', `${path}/versions/${id}`),
      await restore(jonas, board, id),
      await jonas.request('GET', `${path}/deleted`),
    ];

    expect(answers.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403]);
  },
);

it('SVE-03 AK1: with more versions than fit on a page should list each exactly once, and none of another board', async () => {
  const [board, another] = [await sharedBoard(), await sharedBoard()];
  // The page ends among versions that were made at the same moment.
  const dayOf = (index: number): number => {
    if (index < 90) return 3;
    return index < 130 ? 2 : 1;
  };
  const at = (index: number) => new Date(Date.UTC(2026, 11, dayOf(index)));
  const versionAt = (id: Id, index: number, on = board) => ({
    ...{ id, board_id: on, seq: 0, kind: 'automatic' as const, name: null },
    ...{ created_at: at(index), created_by: null, objects: '[]' },
  });
  const ids = Array.from({ length: 150 }, () => randomUUID());
  await server.database
    .insertInto('board_version')
    .values([
      ...ids.map((id, index) => versionAt(id, index)),
      versionAt(randomUUID(), 100, another),
    ])
    .execute();
  const path = `/api/boards/${board}/versions`;
  const first = await aylin.get(path, versionPageSchema);

  const second = await aylin.get(`${path}?cursor=${first.next ?? ''}`, versionPageSchema);

  const found = [...first.items, ...second.items];
  expect([first.items.length, second.items.length, second.next]).toEqual([100, 50, null]);
  expect(found.map(({ id }) => id).toSorted()).toEqual(ids.toSorted());
  const times = found.map((version) => version.at);
  expect(times).toEqual(times.toSorted().toReversed());
});

it('ZUG-10 AK2: with a version of another board should not find it', async () => {
  const [board, elsewhere] = [await sharedBoard(), await sharedBoard()];
  const { id } = await keep(elsewhere);

  const answers = [
    await aylin.request('GET', `/api/boards/${board}/versions/${id}`),
    await restore(aylin, board, id),
    await aylin.request('DELETE', `/api/boards/${board}/versions/${id}`),
  ];

  expect(answers.map(({ status }) => status)).toEqual([404, 404, 404]);
});

it('SVE-03 AK2: with a version shown should contain no editing state', async () => {
  const board = await sharedBoard();
  await write(board, 'Lamps');
  const { id } = await keep(board);

  const { objects } = await aylin.get(`/api/boards/${board}/versions/${id}`, versionContentsSchema);

  expect(objects.map((object) => textOf(object).state)).toEqual(['']);
});
