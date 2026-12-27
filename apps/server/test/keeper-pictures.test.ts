import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, utimes, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  boardDetailsSchema,
  boardVersionSchema,
  deletedPageSchema,
  kinds,
  templateKeys,
  type BoardObject,
  type Id,
} from '@zukumi/model';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, type Database } from '../src/database/database.ts';
import { Documents } from '../src/document/documents.ts';
import { BoardFiles } from '../src/keeper/board-files.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { runRetentionIfDue } from '../src/keeper/retention-run.ts';
import {
  eraseLeftFiles,
  eraseUnusedPictures,
  noteUnusedPictures,
} from '../src/keeper/unused-pictures.ts';
import type { Client } from './support/client.ts';
import { asKeeper } from './support/keeper.ts';
import { pictures } from './support/pictures.ts';
import { startServer, type TestServer } from './support/server.ts';

const dayMs = 24 * 60 * 60_000;
let server: TestServer;
let aylin: Client;
let keeper: Database;
let files: BoardFiles;
let board: Id;

beforeEach(async () => {
  server = await startServer();
  aylin = await server.signIn('aylin');
  keeper = connect(asKeeper(server.databaseUrl));
  files = new BoardFiles(server.mediaDirectory);
  board = await aylin.createBoard('Plans');
});

afterEach(async () => {
  await keeper.destroy();
  await server.close();
});

const daysFromNow = (days: number) => new Date(Date.now() + days * dayMs);

async function upload(picture: Id = randomUUID(), type: 'png' | 'jpeg' = 'png'): Promise<Id> {
  const path = new URL(`/api/boards/${board}/media/${picture}`, server.url);
  const { status } = await fetch(path, {
    method: 'PUT',
    headers: { cookie: aylin.cookie, origin: server.url, 'content-type': `image/${type}` },
    body: new Uint8Array(pictures[type]),
  });
  expect(status).toBe(201);
  return picture;
}

function imageOf(picture: Id): Pick<BoardObject, 'id'> & Record<string, unknown> {
  const props = { ...kinds.image.defaults(), x: 0, y: 0, order: 'V00000', media: picture };
  return { id: randomUUID(), kind: 'image', props, texts: {} };
}

/** Shows the picture on the board and returns the object. */
async function show(picture: Id): Promise<Id> {
  const { id, props } = imageOf(picture);
  await server.app.get(Documents).change(board, async () => ({
    operations: [{ op: 'put', object: { id, kind: 'image', props, texts: {} } as never }],
    result: null,
  }));
  return id;
}

async function takeAway(object: Id): Promise<void> {
  await server.app.get(Documents).change(board, async () => ({
    operations: [{ op: 'delete', object }],
    result: null,
  }));
}

/** As after all periods: only what the board and its versions contain is left. */
async function forgetPast(): Promise<void> {
  await server.app.get(Documents).renewSnapshot(board);
  await sql`delete from board_entry where board_id = ${board}::uuid`.execute(server.database);
  await sql`delete from deleted_object where board_id = ${board}::uuid`.execute(server.database);
}

async function rowOf(picture: Id): Promise<{ unused: boolean } | null> {
  const row = await server.database
    .selectFrom('media')
    .select('unused_since')
    .where('id', '=', picture)
    .executeTakeFirst();
  return row === undefined ? null : { unused: row.unused_since !== null };
}

async function fileOf(picture: Id): Promise<string> {
  const { board_id: owner, sha256 } = await server.database
    .selectFrom('media')
    .select(['board_id', 'sha256'])
    .where('id', '=', picture)
    .executeTakeFirstOrThrow();
  return join(server.mediaDirectory, owner, sha256.toString('hex'));
}

/** Deletes what is due, as the daily run does after it has taken note. */
async function erase(now: Date): Promise<number> {
  const pictures = await eraseUnusedPictures(keeper, now);
  const left = await eraseLeftFiles(keeper, files, now);
  expect([...pictures.failures, ...left.failures]).toEqual([]);
  return pictures.count;
}

/** Notes unused pictures now and deletes them after the days. */
async function pass(days: number): Promise<number> {
  await noteUnusedPictures(keeper, new Date());
  return erase(daysFromNow(days));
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

  const { templates } = body as { templates: { objects: BoardObject[] }[] };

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
  const pictures = new Map([[board, await upload()]]);
  board = await aylin.createBoard('More plans');
  pictures.set(board, await upload());
  const results: unknown[] = [];

  // Each of them once, because the order of the boards is not fixed.
  for (const broken of pictures.keys()) {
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
      [...pictures].map(async ([owner, picture]) => [owner === broken, await rowOf(picture)]),
    );
    results.push({ failure, noted: new Map(noted as [boolean, unknown][]) });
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

it('VWC-05 AK1: with a picture sent once more should give it the whole time again', async () => {
  const picture = await upload();
  await noteUnusedPictures(keeper, new Date());

  await upload(picture);

  expect(await rowOf(picture)).toEqual({ unused: false });
});

it('VWC-05 AK1: with the same picture twice and one in use should keep the file', async () => {
  const [used, unused] = [await upload(), await upload()];
  await show(used);
  const file = await fileOf(used);

  const erased = await pass(31);

  expect(erased).toBe(1);
  expect(await rowOf(unused)).toBeNull();
  expect(existsSync(file)).toBe(true);
});

it('VWC-05 AK1: with the file just stored again should keep it for the picture to come', async () => {
  const picture = await upload();
  const file = await fileOf(picture);
  await noteUnusedPictures(keeper, new Date());
  const later = daysFromNow(31);
  await utimes(file, later, later);

  const erased = await erase(later);

  expect(erased).toBe(1);
  expect(existsSync(file)).toBe(true);
});

it('VWC-05 AK1: with a file that cannot be deleted should do the others and try again the next time', async () => {
  const [first, second] = [await upload(), await upload(randomUUID(), 'jpeg')];
  const [kept, gone] = [await fileOf(first), await fileOf(second)];
  await noteUnusedPictures(keeper, new Date());
  const later = daysFromNow(31);
  await eraseUnusedPictures(keeper, later);
  const discard = files.discard.bind(files);
  files.discard = (owner, name, now) =>
    kept.endsWith(name) ? Promise.reject(new Error('busy')) : discard(owner, name, now);

  const interrupted = await eraseLeftFiles(keeper, files, later);
  const isLeft = existsSync(kept);
  files.discard = discard;
  const repeated = await eraseLeftFiles(keeper, files, later);

  expect(interrupted).toMatchObject({ count: 1, failures: [{ message: 'busy' }] });
  expect(isLeft).toBe(true);
  expect(repeated).toEqual({ count: 1, failures: [] });
  expect([existsSync(kept), existsSync(gone)]).toEqual([false, false]);
});

it.each([
  [59, true],
  [61, false],
])('with a file without a picture for %d minutes should keep it: %s', async (minutes, isKept) => {
  const file = join(server.mediaDirectory, board, 'ab'.repeat(32));
  await mkdir(join(server.mediaDirectory, board));
  await writeFile(file, 'never finished');

  await erase(new Date(Date.now() + minutes * 60_000));

  expect(existsSync(file)).toBe(isKept);
});

it('with a file an interruption has put aside should bring it back for its picture', async () => {
  const picture = await upload();
  await show(picture);
  const file = await fileOf(picture);
  await rename(file, `${file}.gone`);

  await erase(daysFromNow(1));

  expect(existsSync(file)).toBe(true);
});

it('with files of a template or of a board the database does not know should leave them alone', async () => {
  const file = join(server.mediaDirectory, randomUUID(), 'ab'.repeat(32));
  await mkdir(dirname(file));
  await writeFile(file, 'of a board being copied');

  await erase(daysFromNow(400));

  expect(existsSync(file)).toBe(true);
});

/** Orders to delete everything that is deleted on the board for good. */
async function eraseForGood(): Promise<void> {
  const { items } = await aylin.get(`/api/boards/${board}/deleted`, deletedPageSchema);
  const { status } = await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: { steps: items.map(({ seq }) => seq) },
  });
  expect(status).toBe(202);
  const executed = await executeNextOrder(keeper, files, new Date(Date.now() + 60_000));
  expect(executed?.failure).toBeNull();
}

it('SVE-04 AK4: with a picture deleted for good should delete it at once, with its file', async () => {
  const picture = await upload();
  const file = await fileOf(picture);
  await utimes(file, daysFromNow(-1), daysFromNow(-1));
  await takeAway(await show(picture));
  await eraseForGood();

  const erased = await erase(new Date());

  expect(erased).toBe(1);
  expect(await rowOf(picture)).toBeNull();
  expect(existsSync(file)).toBe(false);
});

it('SVE-04 AK4: with the same picture still shown elsewhere should keep it', async () => {
  const picture = await upload();
  await show(picture);
  await takeAway(await show(picture));
  await eraseForGood();

  const erased = await erase(new Date());

  expect(erased).toBe(0);
  expect(await rowOf(picture)).toEqual({ unused: false });
});

it('VWC-05 AK2: with the period of its object over should not begin another one', async () => {
  const picture = await upload();
  await takeAway(await show(picture));
  await server.app.get(Documents).renewSnapshot(board);
  await sql`update deleted_object set deleted_at = now() - interval '31 days'`.execute(
    server.database,
  );

  const result = await runRetentionIfDue(keeper, new Date());

  expect(result?.failures).toEqual([]);
  expect(await erase(new Date())).toBe(1);
  expect(await rowOf(picture)).toBeNull();
});
