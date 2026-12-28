import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { problemSchema } from '@zukumi/model/service';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { BoardFiles } from '../src/keeper/board-files.ts';
import type { ImageCleaner } from '../src/media/image-cleaner.ts';
import type { MediaStore } from '../src/media/media-store.ts';
import { Media } from '../src/media/media.ts';
import { mebibyte } from '../src/media/storage-usage.ts';
import { IMAGE_CLEANER, MEDIA_STORE } from '../src/tokens.ts';
import { insertPart } from '../src/withheld/withheld-store.ts';
import { deleteLeftFiles } from './support/clean-up.ts';
import { pictures } from './support/pictures.ts';
import { beginRound } from './support/running-round.ts';
import { accountOf } from './support/server.ts';
import { upload } from './support/uploads.ts';
import {
  server,
  aylin,
  emil,
  boardWith,
  save,
  saved,
  namesFor,
  insert,
  objectsOn,
  addPicture,
  hasFilesOf,
  withFullStorage,
  filesOf,
  limitObjects,
  placesAfter,
  targets,
  setUp,
  prepare,
  tearDown,
} from './support/own-templates.ts';

beforeAll(setUp);

beforeEach(prepare);

afterAll(tearDown);

it('BRD-06 AK3: with a picture should give template and board files of their own', async () => {
  const board = await aylin.createBoard();
  const media = await addPicture(board);
  const template = await saved(aylin, board);
  const other = await aylin.createBoard();

  await insert(aylin, other, template.id);

  const [image] = await objectsOn(other);
  const own = image?.kind === 'image' ? image.props.media : media;
  const answer = await fetch(new URL(`/api/boards/${other}/media/${own}`, server.url), {
    headers: { cookie: aylin.cookie },
  });
  expect(own).not.toBe(media);
  expect(answer.status).toBe(200);
  expect(await hasFilesOf(template.id)).toBe(true);
});

it.each([
  ['a round going on', 409, 'round_running', (board: Id) => beginRound(server, board)],
  ['no room for its objects', 507, 'quota_exceeded', () => limitObjects(1)],
] as const)(
  'B8: with %s should leave no picture of a refused template',
  async (...[, status, code, hinder]) => {
    const source = await boardWith('Wood');
    await addPicture(source);
    const template = await saved(aylin, source);
    const board = await aylin.createBoard();
    await hinder(board);

    const answer = await insert(aylin, board, template.id);

    await limitObjects(20_000);
    expect([answer.status, problemSchema.parse(answer.body).code]).toEqual([status, code]);
    expect(await filesOf(board)).toEqual([]);
  },
);

it('B8: with two templates at once and room for one should take one and leave no file of the other after the clean-up', async () => {
  const templates: Id[] = [];
  for (const picture of [
    ['png', pictures.png],
    ['jpeg', pictures.jpeg],
  ] as const) {
    const source = await aylin.createBoard();
    await addPicture(source, picture);
    templates.push((await saved(aylin, source)).id);
  }
  const sizes = await server.database
    .selectFrom('template_media')
    .select('bytes')
    .where('template_id', 'in', templates)
    .execute();
  const room = Math.max(...sizes.map(({ bytes }) => bytes));
  const board = await aylin.createBoard();
  await server.database
    .insertInto('media')
    .values({
      ...{ id: randomUUID(), board_id: board, type: 'image/png', width: 1, height: 1 },
      ...{ bytes: 500 * mebibyte - room, sha256: Buffer.alloc(32), created_at: new Date() },
    })
    .execute();

  const answers = await Promise.all(templates.map((template) => insert(aylin, board, template)));

  expect(answers.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([201, 507]);
  await deleteLeftFiles(server);
  expect(await filesOf(board)).toHaveLength(1);
});

it('BRD-06 AK3: with the same picture refused before the pictures are on the board should keep their file', async () => {
  const source = await aylin.createBoard();
  await addPicture(source);
  const template = await saved(aylin, source);
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('emil'), 'edit');
  const { id: picture } = await server.database
    .selectFrom('template_media')
    .select('id')
    .where('template_id', '=', template.id)
    .executeTakeFirstOrThrow();
  const copy = randomUUID();
  const cleaner = server.app.get<ImageCleaner>(IMAGE_CLEANER);
  const clean = cleaner.clean.bind(cleaner);
  vi.spyOn(cleaner, 'clean').mockImplementationOnce(async (bytes) => {
    await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('emil')}`);
    return clean(bytes);
  });

  await server.app
    .get(Media)
    .copyFromTemplate(template.id, board, new Map([[picture, copy]]), async (add) => {
      expect((await upload(emil, board, pictures.png)).status).toBe(404);
      await server.database.transaction().execute(add);
    });

  const answer = await fetch(new URL(`/api/boards/${board}/media/${copy}`, server.url), {
    headers: { cookie: aylin.cookie },
  });
  await answer.arrayBuffer();
  expect(answer.status).toBe(200);
});

it('BRD-06 AK3: with pictures added to the board should touch no file under its lock', async () => {
  const source = await aylin.createBoard();
  await addPicture(source);
  const template = await saved(aylin, source);
  const board = await aylin.createBoard();
  const { id: picture } = await server.database
    .selectFrom('template_media')
    .select('id')
    .where('template_id', '=', template.id)
    .executeTakeFirstOrThrow();
  const store = server.app.get<MediaStore>(MEDIA_STORE);
  const working = (['put', 'has', 'copy', 'delete'] as const).map((name) => vi.spyOn(store, name));
  const calls = () => working.reduce((sum, { mock }) => sum + mock.calls.length, 0);

  const [before, after] = await server.app
    .get(Media)
    .copyFromTemplate(template.id, board, new Map([[picture, randomUUID()]]), async (add) => {
      const copied = calls();
      await server.database.transaction().execute(add);
      return [copied, calls()];
    });

  for (const spy of working) spy.mockRestore();
  expect(before).toBeGreaterThan(0);
  expect(after).toBe(before);
});

it('BRD-06 AK3: with a repeated insertion after the storage has run full should answer as before', async () => {
  const source = await aylin.createBoard();
  await addPicture(source);
  const template = await saved(aylin, source);
  const board = await aylin.createBoard();
  const key = randomUUID();
  const first = await insert(aylin, board, template.id, key);

  const second = await withFullStorage(source, () => insert(aylin, board, template.id, key));

  expect([second.status, second.body]).toEqual([201, first.body]);
  expect(await objectsOn(board)).toHaveLength(1);
});

it('BRD-06 AK3: with no room for the pictures should save nothing at all', async () => {
  const board = await aylin.createBoard();
  await addPicture(board);
  const name = randomUUID();

  const { status, body } = await withFullStorage(board, () => save(aylin, board, { name }));

  expect([status, problemSchema.parse(body).code]).toEqual([507, 'quota_exceeded']);
  expect(await namesFor(aylin)).not.toContain(name);
});

it('BRD-06 AK3: with a saved template should still have its pictures a day later', async () => {
  const board = await aylin.createBoard();
  await addPicture(board);
  const { id } = await saved(aylin, board);

  const places = await placesAfter(24);

  expect(places).toContain(id);
});

it('BRD-06 AK3: with a failure after the pictures were copied should leave none of them', async () => {
  const board = await aylin.createBoard();
  await addPicture(board);
  const before = await placesAfter(24);
  await sql`
    create function refuse_template() returns trigger language plpgsql as $$
    begin raise exception 'interrupted'; end $$
  `.execute(server.database);
  await sql`
    create trigger refuse_template before insert on template_media
    for each row execute function refuse_template()
  `.execute(server.database);

  const { status } = await save(aylin, board);

  await sql`drop trigger refuse_template on template_media`.execute(server.database);
  await sql`drop function refuse_template`.execute(server.database);
  const [early, late] = [await placesAfter(0), await placesAfter(24)];
  expect(status).toBe(500);
  expect(early).toHaveLength(before.length + 1);
  expect(late.toSorted()).toEqual(before.toSorted());
});

it('B8: with the right gone after the pictures were copied should have them deleted at once', async () => {
  const board = await aylin.createBoard();
  await addPicture(board);
  await aylin.share(board, accountOf('emil'), 'full');
  const before = await placesAfter(0);
  const media = server.app.get(Media);
  const copyPictures = media.copyToTemplate.bind(media);
  const copying = vi
    .spyOn(media, 'copyToTemplate')
    .mockImplementationOnce((from, to, images, create) =>
      copyPictures(from, to, images, async (add) => {
        await aylin.request('DELETE', `/api/boards/${board}/access/${accountOf('emil')}`);
        return create(add);
      }),
    );

  const { status } = await save(emil, board);

  copying.mockRestore();
  const orders = await server.database
    .selectFrom('deletion_order')
    .select(['ordered_at', 'next_attempt_at'])
    .where('finished_at', 'is', null)
    .where((order) => order('next_attempt_at', '=', order.ref('ordered_at')))
    .execute();
  expect(status).toBe(404);
  expect(orders).toHaveLength(1);
  expect((await placesAfter(24)).toSorted()).toEqual(before.toSorted());
});

it('B8: with an insertion that breaks off at the very end should leave no picture on the board', async () => {
  const source = await aylin.createBoard();
  await addPicture(source);
  const template = await saved(aylin, source);
  const board = await aylin.createBoard();
  await sql`
    create function refuse_entry() returns trigger language plpgsql as $$
    begin raise exception 'interrupted'; end $$
  `.execute(server.database);
  await sql`
    create trigger refuse_entry before insert on board_entry
    for each row execute function refuse_entry()
  `.execute(server.database);

  const { status } = await insert(aylin, board, template.id);

  await sql`drop trigger refuse_entry on board_entry`.execute(server.database);
  await sql`drop function refuse_entry`.execute(server.database);
  expect(status).toBe(500);
  const known = server.database.selectFrom('media').select('id').where('board_id', '=', board);
  expect(await known.execute()).toEqual([]);
  await deleteLeftFiles(server);
  expect(await filesOf(board)).toEqual([]);
});

it('WRK-13 AK2: with a picture that is hidden elsewhere on the board should take neither it nor its object into a template', async () => {
  const board = await boardWith('Wood');
  const media = await addPicture(board);
  await insertPart(server.database, board, {
    ...{ id: randomUUID(), type: 'object', hiddenBy: accountOf('aylin'), seq: 2 },
    ...{ objects: [], detached: [], secretPictures: [media] },
  });

  const { id } = await saved(aylin, board);

  const kept = await server.database
    .selectFrom('template_media')
    .select('id')
    .where('template_id', '=', id)
    .execute();
  const target = await aylin.createBoard();
  await insert(aylin, target, id);
  expect(kept).toEqual([]);
  expect(await hasFilesOf(id)).toBe(false);
  expect((await objectsOn(target)).map(({ kind }) => kind)).toEqual(['note']);
});

it.each(targets)(
  'BRD-06 AK3: with somebody %s while the pictures are copied should not save the template there',
  async (...[, expected, arrange]) => {
    const { audience, lose } = await arrange();
    const board = await aylin.createBoard();
    await addPicture(board);
    await aylin.share(board, accountOf('emil'), 'full');
    const name = randomUUID();
    const media = server.app.get(Media);
    const copyPictures = media.copyToTemplate.bind(media);
    const copying = vi
      .spyOn(media, 'copyToTemplate')
      .mockImplementationOnce((from, to, images, create) =>
        copyPictures(from, to, images, async (add) => {
          await lose();
          return create(add);
        }),
      );

    const { status } = await save(emil, board, { name, audience });

    copying.mockRestore();
    const templates = await server.database
      .selectFrom('template')
      .select('id')
      .where('name', '=', name)
      .execute();
    expect(status).toBe(expected);
    expect(templates).toEqual([]);
  },
);

it('B8: with one key three times at once should copy the pictures only once', async () => {
  const board = await aylin.createBoard();
  await addPicture(board);
  const files = new BoardFiles(server.mediaDirectory);
  const before = await files.boards();
  const key = randomUUID();

  await Promise.all([1, 2, 3].map(() => save(aylin, board, { key })));

  expect(await files.boards()).toHaveLength(before.length + 1);
});

it('BRD-06 AK3: with the same key at the same time should keep the pictures of the one template only', async () => {
  const board = await aylin.createBoard();
  await addPicture(board);
  const before = await placesAfter(24);
  const key = randomUUID();

  const templates = await Promise.all([1, 2, 3].map(() => saved(aylin, board, { key })));

  const [id = ''] = new Set(templates.map((template) => template.id));
  expect((await placesAfter(24)).toSorted()).toEqual([...before, id].toSorted());
});

it('BRD-06 AK3: with a template deleted should have the keeper delete its pictures', async () => {
  const board = await aylin.createBoard();
  await addPicture(board);
  const { id } = await saved(aylin, board);
  await aylin.request('DELETE', `/api/own-templates/${id}`);

  const places = await placesAfter(0);

  expect(places).not.toContain(id);
  expect(places).toContain(board);
});
