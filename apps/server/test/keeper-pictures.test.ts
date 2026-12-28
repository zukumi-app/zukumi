import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { Id } from '@zukumi/model';
import { boardDetailsSchema, boardVersionSchema, templateKeys } from '@zukumi/model/service';
import { sql } from 'kysely';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { Documents } from '../src/document/documents.ts';
import { noteUnusedPictures } from '../src/keeper/unused-pictures.ts';
import {
  aylin,
  board,
  daysFromNow,
  erase,
  fileOf,
  goToNewBoard,
  imageOf,
  keeper,
  pass,
  prepareTests,
  rowOf,
  server,
  show,
  takeAway,
  upload,
} from './keeper-pictures-setup.ts';

prepareTests();

const shownTemplatesSchema = z.object({
  templates: z.array(z.object({ objects: z.array(z.object({ kind: z.string() })) })),
});

/** As after all periods: only what the board and its versions contain is left. */
async function forgetPast(): Promise<void> {
  await server.app.get(Documents).renewSnapshot(board);
  await sql`delete from board_entry where board_id = ${board}::uuid`.execute(server.database);
  await sql`delete from deleted_object where board_id = ${board}::uuid`.execute(server.database);
}

it.each([
  [30.01, 1],
  [29.99, 0],
])('VWC-05 AK1: with a picture unused for %d days should delete %d', async (days, count) => {
  const picture = await upload();
  const file = await fileOf(picture);

  const erased = await pass(days);

  expect(erased).toBe(count);
  expect(await rowOf(picture)).toEqual(count === 1 ? null : { unused: true });
  expect(existsSync(file)).toBe(count === 0);
});

it('VWC-05 AK1: with an unused picture found for the first time should only take note', async () => {
  const picture = await upload();

  const noted = await noteUnusedPictures(keeper, new Date());
  const erased = await erase(new Date());

  expect([noted, erased]).toEqual([1, 0]);
  expect(await rowOf(picture)).toEqual({ unused: true });
});

const uses: readonly (readonly [string, (picture: Id) => Promise<unknown>])[] = [
  [
    'on the board',
    async (picture) => {
      await show(picture);
      await forgetPast();
    },
  ],
  [
    'in the latest changes only',
    async (picture) => {
      await takeAway(await show(picture));
      await server.app.get(Documents).renewSnapshot(board);
      await sql`delete from deleted_object`.execute(server.database);
    },
  ],
  [
    'in a deleted object',
    async (picture) => {
      await takeAway(await show(picture));
      await server.app.get(Documents).renewSnapshot(board);
      await sql`delete from board_entry`.execute(server.database);
    },
  ],
  [
    'in a version',
    async (picture) => {
      const object = await show(picture);
      const { body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
        body: { name: 'Milestone' },
      });
      boardVersionSchema.parse(body);
      await takeAway(object);
      await forgetPast();
    },
  ],
  [
    'in a hidden object',
    async (picture) => {
      const object = imageOf(picture);
      await hide([]);
      await sql`
        insert into withheld_object (board_id, object_id, part_id, object)
        select board_id, ${object.id}::uuid, id, ${JSON.stringify(object)}::jsonb
        from withheld_part
      `.execute(server.database);
    },
  ],
  ['among the secret pictures of something hidden', (picture) => hide([picture])],
  [
    'on a board in the trash',
    async (picture) => {
      await show(picture);
      await forgetPast();
      const { status } = await aylin.request('POST', `/api/boards/${board}/trash`);
      expect(status).toBe(204);
    },
  ],
  [
    'in a property nobody knows yet, written in capitals',
    async (picture) => {
      await show(picture);
      await forgetPast();
      await sql`
        update board_snapshot set objects = ${JSON.stringify([
          { id: randomUUID(), kind: 'album', props: { pages: [{ cover: picture.toUpperCase() }] } },
        ])}::jsonb
        where board_id = ${board}::uuid
      `.execute(server.database);
    },
  ],
];

function hide(secret: readonly Id[]): Promise<unknown> {
  return sql`
    insert into withheld_part (board_id, id, type, hidden_by, seq, detached, secret_pictures)
    values (${board}::uuid, ${randomUUID()}::uuid, 'object', gen_random_uuid(), 1, '[]',
      ${secret}::uuid[])
  `.execute(server.database);
}

it.each(uses)('VWC-05 AK1: with a picture %s should keep it', async (_place, use) => {
  const picture = await upload();
  await use(picture);

  const erased = await pass(400);

  expect(erased).toBe(0);
  expect(await rowOf(picture)).toEqual({ unused: false });
  expect(existsSync(await fileOf(picture))).toBe(true);
});

it('BRD-05 AK3: with the original gone should keep the picture of the copy', async () => {
  const picture = await upload();
  const object = await show(picture);
  await noteUnusedPictures(keeper, new Date());
  await server.database.updateTable('media').set({ unused_since: new Date() }).execute();
  const { body } = await aylin.request('POST', `/api/boards/${board}/copies`, {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'The copy', withVoteResults: false },
  });
  const copy = boardDetailsSchema.parse(body).id;
  await takeAway(object);
  await forgetPast();
  const { id: copied, unused_since: unusedSince } = await server.database
    .selectFrom('media')
    .select(['id', 'unused_since'])
    .where('board_id', '=', copy)
    .executeTakeFirstOrThrow();

  const erased = await pass(31);

  expect(unusedSince).toBeNull();
  expect(erased).toBe(1);
  expect(await rowOf(picture)).toBeNull();
  expect(await rowOf(copied)).toEqual({ unused: false });
  expect(existsSync(await fileOf(copied))).toBe(true);
});

it('VWC-05 AK1: with the built-in templates should find no picture nobody would know of', async () => {
  const { body } = await aylin.request('GET', '/api/templates?language=en');

  const { templates } = shownTemplatesSchema.parse(body);

  expect(templates).toHaveLength(templateKeys.length);
  expect(
    templates.flatMap(({ objects }) => objects).filter(({ kind }) => kind === 'image'),
  ).toEqual([]);
});

it('VWC-05 AK1: with a picture used again after the note should keep it and forget the note', async () => {
  const picture = await upload();
  await noteUnusedPictures(keeper, new Date());
  await show(picture);

  const erased = await erase(daysFromNow(31));

  expect(erased).toBe(0);
  expect(await rowOf(picture)).toEqual({ unused: false });
});

/** Holds the search in the versions, does something and lets the search go on. */
async function whileSearching<T>(act: () => Promise<T>): Promise<{ erased: number; result: T }> {
  const { erasing, result } = await server.database.transaction().execute(async (transaction) => {
    await sql`lock table board_version in access exclusive mode`.execute(transaction);
    const running = erase(daysFromNow(31));
    await expect
      .poll(async () => {
        const { rows } = await sql`
          select from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'
        `.execute(server.database);
        return rows.length;
      })
      .toBe(1);
    // Wrapped, because the transaction would wait for the promise itself.
    return { erasing: running, result: await act() };
  });
  return { erased: await erasing, result };
}

it('VWC-05 AK1: with a board being searched should let people change it meanwhile', async () => {
  const picture = await upload();
  await noteUnusedPictures(keeper, new Date());

  const { erased, result } = await whileSearching(() =>
    aylin.request('PATCH', `/api/boards/${board}`, {
      headers: { 'if-match': '"1"' },
      body: { name: 'Renamed' },
    }),
  );

  expect(result.status).toBe(200);
  expect(erased).toBe(1);
  expect(await rowOf(picture)).toBeNull();
});

it('VWC-05 AK1: with a picture used while the board is searched should keep it', async () => {
  const picture = await upload();
  await noteUnusedPictures(keeper, new Date());

  const { erased } = await whileSearching(() => show(picture));

  const later = await erase(daysFromNow(32));
  expect([erased, later]).toEqual([0, 0]);
  expect(await rowOf(picture)).toEqual({ unused: false });
  expect(existsSync(await fileOf(picture))).toBe(true);
});

it('VWC-05 AK1: with a picture sent again while the board is searched should keep it', async () => {
  const picture = await upload();
  await noteUnusedPictures(keeper, new Date());

  const { erased } = await whileSearching(() => upload(picture));

  expect(erased).toBe(0);
  expect(await rowOf(picture)).toEqual({ unused: false });
});

it.each([10, 50])(
  'Q-10: with %d large versions to search should keep nobody waiting for a second',
  { timeout: 120_000 },
  async (versions) => {
    await upload();
    await sql`
      insert into board_version (id, board_id, seq, kind, name, created_at, objects)
      select gen_random_uuid(), ${board}::uuid, number, 'named', 'Version ' || number, now(), (
        select jsonb_agg(jsonb_build_object(
          'id', gen_random_uuid(), 'kind', 'note', 'text', repeat('Bring two ladders ', 20)
        )) from generate_series(1, 1000)
      )
      from generate_series(1, ${versions}::int) as number
    `.execute(server.database);
    await noteUnusedPictures(keeper, new Date());
    const search = { isRunning: true };
    const erasing = erase(daysFromNow(31)).finally(() => {
      search.isRunning = false;
    });
    const waits: number[] = [];

    for (let version = 1; search.isRunning && version <= 100; version += 1) {
      const from = performance.now();
      const { status } = await aylin.request('PATCH', `/api/boards/${board}`, {
        headers: { 'if-match': `"${String(version)}"` },
        body: { name: `Renamed ${String(version)}` },
      });
      expect(status).toBe(200);
      waits.push(performance.now() - from);
    }

    expect(await erasing).toBe(1);
    expect(Math.max(...waits)).toBeLessThan(1000);
  },
);

it('VWC-05 AK1: with a board that cannot be searched should name the failure and still note the others', async () => {
  const pictureOf = new Map([[board, await upload()]]);
  await goToNewBoard('More plans');
  pictureOf.set(board, await upload());
  const results: unknown[] = [];

  // Each of them once, because the order of the boards is not fixed.
  for (const broken of pictureOf.keys()) {
    await server.database.updateTable('media').set({ unused_since: null }).execute();
    const failing = keeper.withPlugin({
      transformQuery: ({ node }) => {
        const query = JSON.stringify(node);
        if (query.includes('jsonb_path_query') && query.includes(broken))
          throw new Error('timeout');
        return node;
      },
      transformResult: ({ result }) => Promise.resolve(result),
    });
    const failure: unknown = await noteUnusedPictures(failing, new Date()).catch(
      (error: unknown) => error,
    );
    const noted = await Promise.all(
      [...pictureOf].map(async ([owner, picture]): Promise<[boolean, unknown]> => [
        owner === broken,
        await rowOf(picture),
      ]),
    );
    results.push({ failure, noted: new Map(noted) });
  }

  const expected = {
    failure: expect.objectContaining({ message: 'timeout' }) as unknown,
    noted: new Map([
      [true, { unused: false }],
      [false, { unused: true }],
    ]),
  };
  expect(results).toEqual([expected, expected]);
});
