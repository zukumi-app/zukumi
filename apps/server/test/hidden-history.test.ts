import { randomUUID } from 'node:crypto';
import { kinds, type BoardObject, type Id, type Operation } from '@zukumi/model';
import {
  boardVersionSchema,
  deletedPageSchema,
  restoredVersionSchema,
  versionContentsSchema,
  type BoardVersion,
} from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, newText, transaction } from './support/changes.ts';
import { idIn, type Client } from './support/client.ts';
import { uploadPicture } from './support/pictures.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const hiddenText = 'Zwirbelkranz';
/** Until everybody may see again what somebody has shown. */
const showingDelayMs = 1_000;
let server: TestServer;
/** Owns the boards. */
let aylin: Client;
/** Moderates and hides the frame. */
let jonas: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
});

afterAll(async () => {
  await server.close();
});

async function work(board: Id, ...operations: Operation[]): Promise<void> {
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  const results = await copy.submit(accountOf('aylin'), [transaction(...operations)]);
  leave();
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('A change was refused');
}

async function objectsOn(board: Id): Promise<readonly BoardObject[]> {
  return (await server.app.get(Documents).open(board)).objects;
}

async function keep(board: Id): Promise<BoardVersion> {
  const path = `/api/boards/${board}/versions`;
  const { body } = await aylin.request('POST', path, { body: { name: 'Milestone' } });
  return boardVersionSchema.parse(body);
}

async function ask(
  board: Id,
  id: Id,
  action: 'hide' | 'show',
  what: 'frames' | 'objects' = 'frames',
): Promise<void> {
  const path = `/api/boards/${board}/${what}/${id}/${action}`;
  const { status } = await jonas.request('POST', path);
  if (status !== 204) throw new Error(`The server refused to ${action} the contents`);
}

async function restore(board: Id, version: Id): Promise<number> {
  const path = `/api/boards/${board}/versions/${version}/restore`;
  return (await aylin.request('POST', path)).status;
}

function contentsOf(client: Client, board: Id, version: Id) {
  return client.get(`/api/boards/${board}/versions/${version}`, versionContentsSchema);
}

function deletedOn(client: Client, board: Id) {
  return client.get(`/api/boards/${board}/deleted`, deletedPageSchema);
}

/** When everybody may see what was shown last. */
async function shownAt(board: Id): Promise<number> {
  const { rows } = await sql<{ at: Date }>`
    select max(shown_at) as at from board_entry where board_id = ${board}
  `.execute(server.database);
  const [last] = rows;
  if (last === undefined) throw new Error('Nothing was shown');
  return last.at.getTime();
}

/** A frame with two notes, one of which is deleted after the version. Nothing is hidden yet. */
async function prepare() {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const [frame, inside, deleted, outside] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];
  const place = { x: 0, y: 0, width: 2_000, height: 1_000, order: 'V00001' };
  await work(
    board,
    {
      op: 'create',
      object: frame,
      kind: 'frame',
      props: { ...kinds.frame.defaults(), ...place },
    },
    newNote(inside, { x: 50, y: 50, parent: frame, order: 'V00002' }),
    newText(inside, hiddenText),
    newNote(deleted, { x: 400, y: 50, parent: frame, order: 'V00003' }),
    newText(deleted, hiddenText),
    newNote(outside, { x: 5_000, order: 'V00004' }),
    newText(outside, 'For everybody'),
  );
  const version = await keep(board);
  await work(board, { op: 'delete', object: deleted });
  return { board, frame, inside, deleted, outside, version: version.id };
}

const idsOf = (objects: readonly BoardObject[]): Id[] => objects.map(({ id }) => id);

it('WRK-13 AK2: with a version from before should show nobody what is hidden now', async () => {
  const { board, frame, outside, version } = await prepare();
  const before = await contentsOf(jonas, board, version);
  await ask(board, frame, 'hide');

  const seen = await Promise.all(
    [aylin, jonas].map((client) => contentsOf(client, board, version)),
  );

  expect(before.objects).toHaveLength(4);
  expect(seen.map(({ objects }) => idsOf(objects))).toEqual([[outside], [outside]]);
  expect(JSON.stringify(seen)).not.toContain(hiddenText);
});

it('WRK-13 AK2: with a version from before opened as a new board should leave out what is hidden', async () => {
  const { board, frame, version } = await prepare();
  await ask(board, frame, 'hide');

  const { status, body } = await jonas.request('POST', `/api/boards/${board}/copies`, {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'As it was', withVoteResults: false, version },
  });

  const objects = await objectsOn(idIn({ body }));
  expect(status).toBe(201);
  expect(objects.map(({ kind }) => kind)).toEqual(['note']);
  expect(JSON.stringify(objects)).not.toContain(hiddenText);
});

it('WRK-13 AK2: with something deleted from a frame before it was hidden should no longer list it', async () => {
  const { board, frame, deleted } = await prepare();
  const before = await deletedOn(jonas, board);
  await ask(board, frame, 'hide');

  const seen = await Promise.all([aylin, jonas].map((client) => deletedOn(client, board)));

  expect(before.items.flatMap(({ ids }) => ids)).toEqual([deleted]);
  expect(seen.map(({ items }) => items)).toEqual([[], []]);
});

it.each([
  ['frame', 'in one step', true],
  ['frame', 'one after the other', false],
  ['stack', 'one after the other', false],
] as const)(
  'WRK-13 AK2: with a note and the %s around it deleted %s should list neither',
  async (kind, _order, isTogether) => {
    const { board, frame } = await prepare();
    const [holder, note] = [randomUUID(), randomUUID()];
    const place = { x: 100, y: 100, parent: frame, order: 'V00005' };
    const create: Operation =
      kind === 'frame'
        ? { op: 'create', object: holder, kind, props: { ...kinds.frame.defaults(), ...place } }
        : { op: 'create', object: holder, kind, props: { ...kinds.stack.defaults(), ...place } };
    await work(
      board,
      create,
      newNote(note, { x: 150, y: 150, parent: holder, order: 'V00006' }),
      newText(note, hiddenText),
    );
    const gone: Operation[] = [note, holder].map((object) => ({ op: 'delete', object }));
    for (const step of isTogether ? [gone] : gone.map((each) => [each])) {
      await work(board, ...step);
    }
    await ask(board, frame, 'hide');

    const { items } = await deletedOn(aylin, board);

    expect(items).toEqual([]);
  },
);

it('WRK-13 AK4: with a version brought back should leave a hidden frame and its contents alone', async () => {
  const { board, frame, inside, outside, version } = await prepare();
  await ask(board, frame, 'hide');
  await work(board, { op: 'delete', object: outside });

  const status = await restore(board, version);

  const during = await objectsOn(board);
  await ask(board, frame, 'show');
  server.advanceTime(showingDelayMs);
  expect(status).toBeLessThan(300);
  expect(idsOf(during).toSorted()).toEqual([frame, outside].toSorted());
  expect(JSON.stringify(during)).not.toContain(hiddenText);
  expect(idsOf(await objectsOn(board)).toSorted()).toEqual([frame, inside, outside].toSorted());
});

it('SVE-04 AK4: with something of the step shown since the person looked should delete nothing for good', async () => {
  const { board, frame, inside, outside } = await prepare();
  await work(board, { op: 'delete', object: inside }, { op: 'delete', object: outside });
  await ask(board, frame, 'hide');
  const { items } = await deletedOn(aylin, board);
  await ask(board, frame, 'show');
  server.advanceTime(showingDelayMs);

  const { status } = await aylin.request('POST', `/api/boards/${board}/deleted/erase`, {
    body: {
      steps: items.map(({ seq }) => seq),
      fingerprints: items.map(({ fingerprint }) => fingerprint),
    },
  });

  const orders = await server.database
    .selectFrom('deletion_order')
    .select('objects')
    .where('board_id', '=', board)
    .execute();
  expect(items.map(({ ids }) => ids)).toEqual([[outside]]);
  expect(orders).toEqual([]);
  expect(status).toBe(412);
});

it('WRK-13 AK5: with a version from the time in between should not hide the frame again', async () => {
  const { board, frame, outside } = await prepare();
  await ask(board, frame, 'hide');
  const version = await keep(board);
  await ask(board, frame, 'show');
  server.advanceTime(showingDelayMs);
  await work(board, { op: 'delete', object: outside });

  const status = await restore(board, version.id);

  const objects = await objectsOn(board);
  expect(status).toBeLessThan(300);
  expect(objects.find(({ id }) => id === frame)?.props).toMatchObject({ isVeiled: false });
});
function newImage(object: Id, media: Id): Operation {
  const props = { ...kinds.image.defaults(), x: 0, y: 0, order: 'V00001', media };
  return { op: 'create', object, kind: 'image', props };
}

interface HiddenPicture {
  readonly board: Id;
  readonly media: Id;
  /** Shows the picture in the version and is deleted now. */
  readonly image: Id;
  /** Shows the same picture and is hidden now. */
  readonly duplicate: Id;
  readonly note: Id;
  readonly version: Id;
}

/** The version shows a picture that now belongs to nothing but a hidden object. */
async function prepareHiddenPicture(): Promise<HiddenPicture> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const media = await uploadPicture(aylin, board);
  const [image, duplicate, note] = [randomUUID(), randomUUID(), randomUUID()];
  await work(board, newImage(image, media), newNote(note, { x: 5_000 }));
  const { id: version } = await keep(board);
  await work(board, newImage(duplicate, media));
  await work(board, { op: 'delete', object: image }, { op: 'delete', object: note });
  await ask(board, duplicate, 'hide', 'objects');
  return { board, media, image, duplicate, note, version };
}

it('WRK-13 AK2: with a version that shows a picture hidden since should leave out its object', async () => {
  const { board, note, version } = await prepareHiddenPicture();

  const { objects } = await contentsOf(aylin, board, version);

  expect(idsOf(objects)).toEqual([note]);
});

it('WRK-13 AK2: with a deleted object whose picture is hidden since should not bring it back empty', async () => {
  const { board, media, image, duplicate, note } = await prepareHiddenPicture();
  const emil = await server.signIn('emil');
  await aylin.share(board, accountOf('emil'), 'edit');
  const listed = async () => (await deletedOn(emil, board)).items.flatMap(({ ids }) => ids);
  const pictureFor = async ({ cookie }: Client) =>
    (
      await fetch(new URL(`/api/boards/${board}/media/${media}`, server.url), {
        headers: { cookie },
      })
    ).status;

  const during = await listed();
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.submit(accountOf('emil'), [transaction({ op: 'restore', object: image })]);
  leave();

  const shown = idsOf(await objectsOn(board));
  const file = await pictureFor(emil);
  await ask(board, duplicate, 'show', 'objects');
  server.advanceTime(showingDelayMs);
  expect(during).toEqual([note]);
  expect(shown).toEqual([]);
  expect(file).toBe(404);
  expect((await listed()).toSorted()).toEqual([image, note].toSorted());
  expect(await pictureFor(emil)).toBe(200);
});

it('WRK-13 AK2: with such a version brought back should show no empty picture, but bring it once it is shown again', async () => {
  const { board, media, image, duplicate, note, version } = await prepareHiddenPicture();

  const first = await restore(board, version);

  const during = idsOf(await objectsOn(board));
  await ask(board, duplicate, 'show', 'objects');
  server.advanceTime(showingDelayMs);
  const second = await restore(board, version);
  const seen = await fetch(new URL(`/api/boards/${board}/media/${media}`, aylin.url), {
    headers: { cookie: aylin.cookie },
  });
  expect([first, second].every((status) => status < 300)).toBe(true);
  expect(during).toEqual([note]);
  expect(idsOf(await objectsOn(board)).toSorted()).toEqual([image, note].toSorted());
  expect(seen.status).toBe(200);
});

it('WRK-13 AK2: with such a version brought back should only tell people who may see what is hidden', async () => {
  const { board, duplicate, version } = await prepareHiddenPicture();
  const emil = await server.signIn('emil');
  await aylin.share(board, accountOf('emil'), 'edit');
  const restoredBy = async (client: Client) =>
    (await client.request('POST', `/api/boards/${board}/versions/${version}/restore`)).body;

  const during = [await restoredBy(aylin), await restoredBy(jonas), await restoredBy(emil)];
  await ask(board, duplicate, 'show', 'objects');
  server.advanceTime(showingDelayMs);
  const after = await restoredBy(aylin);

  expect(during.map((body) => restoredVersionSchema.parse(body).lacksPictures)).toEqual([
    true,
    true,
    undefined,
  ]);
  expect(after).not.toHaveProperty('lacksPictures');
});

it.each([
  ['a version', (board: Id, version: Id) => `/api/boards/${board}/versions/${version}`],
  ['what was deleted', (board: Id) => `/api/boards/${board}/deleted`],
])(
  'WRK-13 AK2: with %s read right after showing should wait for the time of everybody',
  async (_case, pathOf) => {
    const { board, frame, version } = await prepare();
    await ask(board, frame, 'hide');
    await ask(board, frame, 'show');

    const { body } = await aylin.request('GET', pathOf(board, version));
    const answeredAt = server.now();

    expect(JSON.stringify(body)).toContain(hiddenText);
    expect(answeredAt).toBeGreaterThanOrEqual(await shownAt(board));
  },
);

it('WRK-13 AK2: with a version opened as a new board right after showing should wait for the time of everybody', async () => {
  const { board, frame, version } = await prepare();
  await ask(board, frame, 'hide');
  await ask(board, frame, 'show');

  const { status, body } = await aylin.request('POST', `/api/boards/${board}/copies`, {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'As it was', withVoteResults: false, version },
  });
  const answeredAt = server.now();

  expect(status).toBe(201);
  expect(JSON.stringify(await objectsOn(idIn({ body })))).toContain(hiddenText);
  expect(answeredAt).toBeGreaterThanOrEqual(await shownAt(board));
});
