import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  emptyTextField,
  kinds,
  picturesIn,
  plainText,
  type BoardObject,
  type Id,
  type NewObject,
} from '@zukumi/model';
import { boardDetailsSchema, voteInfoSchema, type AgendaStep } from '@zukumi/model/service';
import { sql } from 'kysely';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { BoardAccess } from '../src/access/board-access.ts';
import type { Clock } from '../src/clock.ts';
import { Copies } from '../src/copies/copies.ts';
import { Documents } from '../src/document/documents.ts';
import type { Session } from '../src/identity/sessions.ts';
import { BoardFiles } from '../src/keeper/board-files.ts';
import type { MediaStore } from '../src/media/media-store.ts';
import { Media } from '../src/media/media.ts';
import { CLOCK, MEDIA_STORE } from '../src/tokens.ts';
import { insertPart } from '../src/withheld/withheld-store.ts';
import { replaceSteps, stepsOf } from '../src/workshop/workshop-store.ts';
import { Boards } from '../src/workspace/boards.ts';
import { newNote, newText, textOf, transaction } from './support/changes.ts';
import { idIn } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { uploadPicture } from './support/pictures.ts';
import { accountOf } from './support/server.ts';
import { commentsOf, saying, somewhere, startThread } from './support/talk.ts';
import {
  aylin,
  boardWithImage,
  choice,
  copy,
  image,
  jonas,
  placesAfter,
  prepareTests,
  put,
  server,
} from './copies-setup.ts';

prepareTests();

const votesSchema = z.object({ items: z.array(voteInfoSchema) });

async function copied(board: Id, body: object = choice): Promise<Id> {
  return boardDetailsSchema.parse((await copy(aylin, board, randomUUID(), body)).body).id;
}

async function objectsOn(board: Id): Promise<BoardObject[]> {
  const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
  return objects;
}

function frame(id: Id): NewObject {
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000' };
  return { id, kind: 'frame', props, texts: { text: emptyTextField(id) } };
}

/** Writes and deletes on the board like a browser. */
async function work(board: Id, ...changes: Parameters<typeof transaction>[]): Promise<void> {
  const live = await LiveConnection.join(aylin, board);
  for (const operations of changes) {
    live.send({ type: 'transactions', transactions: [transaction(...operations)] });
  }
  await live.until('all results', () => live.of('results').length === changes.length || undefined);
  live.socket.close();
}

it('BRD-04 AK1: with a copy should have the same contents under other ids', async () => {
  const board = await aylin.createBoard();
  const note = randomUUID();
  await work(board, [newNote(note, { x: 40 }), newText(note, 'Buy lamps')]);

  const id = await copied(board);

  const [object] = await objectsOn(id);
  expect(plainText(textOf(object).content)).toBe('Buy lamps');
  expect(object).toMatchObject({ kind: 'note', props: { x: 40, author: accountOf('aylin') } });
  expect(object?.id).not.toBe(note);
});

it('BRD-04 AK1: with a copy should let people write in its texts', async () => {
  const board = await aylin.createBoard();
  const note = randomUUID();
  await work(board, [newNote(note), newText(note, 'Before')]);
  const id = await copied(board);
  const [object] = await objectsOn(id);
  if (object === undefined) throw new Error('The copy is empty');

  await work(id, [newText(object.id, 'After', textOf(object))]);

  const texts = await Promise.all(
    [board, id].map(async (each) => plainText(textOf((await objectsOn(each))[0]).content)),
  );
  expect(texts).toEqual(['Before', 'After']);
});

it('BRD-04 AK1: with deleted contents should copy neither them nor who has access', async () => {
  const hiddenText = 'Zwirbelkranz';
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const note = randomUUID();
  await work(board, [newNote(note), newText(note, hiddenText)], [{ op: 'delete', object: note }]);

  const id = await copied(board);

  const deleted = await server.database
    .selectFrom('deleted_object')
    .select('object_id')
    .where('board_id', '=', id)
    .execute();
  expect(await objectsOn(id)).toEqual([]);
  expect(deleted).toEqual([]);
  expect((await jonas.request('GET', `/api/boards/${id}`)).status).toBe(404);
});

it('BRD-04 AK1: with comments on the board should copy none of them', async () => {
  const board = await aylin.createBoard();
  const note = randomUUID();
  await work(board, [newNote(note), newText(note, 'Buy lamps')]);
  await startThread(aylin, board, saying('Which ones?'), { type: 'object', object: note });
  await startThread(aylin, board, saying('More light here'), somewhere);

  const id = await copied(board);

  expect((await commentsOf(aylin, id)).threads).toEqual([]);
  expect((await commentsOf(aylin, board)).threads).toHaveLength(2);
  expect(await objectsOn(id)).toHaveLength(1);
});

it('BRD-04 AK1: with an image should give the copy a file of its own', async () => {
  const { board, media } = await boardWithImage();

  const id = await copied(board);

  const [shown] = await objectsOn(id);
  const own = shown?.kind === 'image' ? shown.props.media : media;
  const answer = await fetch(new URL(`/api/boards/${id}/media/${own}`, server.url), {
    headers: { cookie: aylin.cookie },
  });
  expect(own).not.toBe(media);
  expect(answer.status).toBe(200);
});

it('WRK-13 AK2: with a picture that is hidden elsewhere on the board should not take it into the copy', async () => {
  const { board, media } = await boardWithImage();
  await insertPart(server.database, board, {
    ...{ id: randomUUID(), type: 'object', hiddenBy: accountOf('aylin'), seq: 2 },
    ...{ objects: [], detached: [], secretPictures: [media] },
  });

  const id = await copied(board);

  const known = await server.database
    .selectFrom('media')
    .select('id')
    .where('board_id', '=', id)
    .execute();
  expect(known).toEqual([]);
  expect(await new BoardFiles(server.mediaDirectory).boards()).not.toContain(id);
});

it.each(['a version', 'a board'])(
  'WRK-13 AK2: with %s that shows a picture hidden since should copy everything but its object and what is tied to it',
  async (source) => {
    const { board, media, object } = await boardWithImage();
    const [duplicate, note, line, group] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const { start, end, ...connector } = kinds.connector.defaults();
    const ends = { start: { ...start, object: note }, end: { ...end, object } };
    await work(board, [newNote(note, { groups: [group] })]);
    const picture = image(object, media);
    if (picture.kind !== 'image') throw new Error('It is a picture');
    const tied: NewObject[] = [
      { ...picture, props: { ...picture.props, groups: [group] } },
      {
        id: line,
        kind: 'connector',
        texts: {},
        props: { ...connector, ...ends, x: 0, y: 0, order: 'V00001' },
      },
    ];
    await put(board, ...tied);
    const versions = `/api/boards/${board}/versions`;
    const { body } = await aylin.request('POST', versions, { body: { name: 'Before' } });
    const version = idIn({ body });
    await put(board, image(duplicate, media), image(object, await uploadPicture(aylin, board)));
    const hiding = await aylin.request('POST', `/api/boards/${board}/objects/${duplicate}/hide`);
    if (source !== 'a version') await put(board, ...tied);

    const id = await copied(board, source === 'a version' ? { ...choice, version } : choice);

    const objects = await objectsOn(id);
    const answers = await Promise.all(
      objects
        .flatMap(picturesIn)
        .map((found) => aylin.request('GET', `/api/boards/${id}/media/${found}`)),
    );
    expect(hiding.status).toBe(204);
    expect(answers.map(({ status }) => status)).toEqual([]);
    expect(objects.map(({ kind }) => kind)).toEqual(['note']);
  },
);

it('BRD-04 AK1: with a copy that fails after its pictures were copied should leave none of them after an hour', async () => {
  const { board } = await boardWithImage();
  const before = await placesAfter(61);
  await sql`
    create function refuse_copy() returns trigger language plpgsql as $$
    begin raise exception 'interrupted'; end $$
  `.execute(server.database);
  await sql`
    create trigger refuse_copy before insert on media for each row execute function refuse_copy()
  `.execute(server.database);

  const { status } = await copy(aylin, board);

  await sql`drop trigger refuse_copy on media`.execute(server.database);
  await sql`drop function refuse_copy`.execute(server.database);
  const [early, late] = [await placesAfter(59), await placesAfter(61)];
  expect(status).toBe(500);
  expect(before).toContain(board);
  expect(early).toHaveLength(before.length + 1);
  expect(late.toSorted()).toEqual(before.toSorted());
});

it('BRD-04 AK1: with pictures that take over an hour to copy should make no copy and leave none of them', async () => {
  const { board } = await boardWithImage();
  const before = await placesAfter(61);
  const store = server.app.get<MediaStore>(MEDIA_STORE);
  const copyFile = store.copy.bind(store);
  const copying = vi.spyOn(store, 'copy').mockImplementationOnce(async (from, to) => {
    const isThere = await copyFile(from, to);
    server.advanceTime(61 * 60_000);
    await placesAfter(61);
    return isThere;
  });

  const { status } = await copy(aylin, board);

  copying.mockRestore();
  server.advanceTime(-61 * 60_000);
  expect(status).toBe(503);
  expect((await placesAfter(62)).toSorted()).toEqual(before.toSorted());
});

it('B8: with three requests with one key at once should copy the pictures only once', async () => {
  const { board } = await boardWithImage();
  const files = new BoardFiles(server.mediaDirectory);
  const before = await files.boards();
  const key = randomUUID();

  await Promise.all([1, 2, 3].map(() => copy(aylin, board, key)));

  expect(await files.boards()).toHaveLength(before.length + 1);
});

it('B8: with the same request on two instances at once should have the files of the slower one deleted at once', async () => {
  const { board } = await boardWithImage();
  const before = await placesAfter(61);
  const { app, database } = server;
  // Another instance knows nothing about who is waiting here.
  const other = new Copies({
    ...{ database, clock: app.get<Clock>(CLOCK), access: app.get(BoardAccess) },
    ...{ boards: app.get(Boards), documents: app.get(Documents), media: app.get(Media) },
  });
  const { organization } = await database
    .selectFrom('account')
    .select('organization_id as organization')
    .where('id', '=', accountOf('aylin'))
    .executeTakeFirstOrThrow();
  const session: Session = {
    ...{ hash: Buffer.alloc(32), secret: Buffer.alloc(32), organization, board: null },
    ...{ role: 'member', expiresAt: new Date(Date.now() + 60_000), awaitsLanguage: false },
    person: { id: accountOf('aylin'), name: 'Aylin Torun', color: 'ocean', label: null },
  };
  const key = randomUUID();

  const copies = await Promise.all(
    [app.get(Copies), other].map((instance) => instance.create(board, session, key, choice)),
  );

  const [id = ''] = new Set(copies.map((made) => made.id));
  expect((await placesAfter(0)).toSorted()).toEqual([...before, id].toSorted());
});

it('BRD-04 AK1: with a repeated request should keep the pictures of the one copy only', async () => {
  const { board } = await boardWithImage();
  const before = await placesAfter(61);
  const key = randomUUID();

  const answers = await Promise.all([1, 2, 3].map(() => copy(aylin, board, key)));

  const [id = ''] = new Set(answers.map(({ body }) => boardDetailsSchema.parse(body).id));
  expect((await placesAfter(61)).toSorted()).toEqual([...before, id].toSorted());
});

it('BRD-04 AK1: with an agenda should lead its steps to the copied frames', async () => {
  const board = await aylin.createBoard();
  const object = randomUUID();
  await put(board, frame(object));
  const step: AgendaStep = {
    id: randomUUID(),
    brief: 'Collect ideas',
    frame: object,
    durationMs: null,
    tools: null,
    activity: {
      type: 'hidden',
      settings: {
        area: { type: 'frame', frame: object },
        names: 'shown',
        others: 'count',
        look: null,
      },
    },
  };
  await replaceSteps(server.database, board, [step]);

  const id = await copied(board);

  const [copiedFrame] = await objectsOn(id);
  const steps = await stepsOf(server.database, id);
  expect(steps).toMatchObject([
    {
      brief: 'Collect ideas',
      frame: copiedFrame?.id,
      activity: { settings: { area: { frame: copiedFrame?.id } } },
    },
  ]);
});

it.each([
  [true, 1],
  [false, 0],
])(
  'WRK-07 AK5: with the choice %s for the results should copy %i of one vote',
  async (withVoteResults, expected) => {
    const board = await aylin.createBoard();
    const note = randomUUID();
    await work(board, [newNote(note)]);
    await server.database
      .insertInto('vote')
      .values({
        id: randomUUID(),
        board_id: board,
        question: 'Which one?',
        per_person: 3,
        per_object: 1,
        frame_id: null,
        guests_may_vote: true,
        started_at: new Date(),
        ends_at: null,
        remaining_ms: null,
        closed_at: new Date(),
        result: JSON.stringify({ ranking: [{ object: note, votes: 2 }], voters: 2 }),
      })
      .execute();

    const id = await copied(board, { ...choice, withVoteResults });

    const { items } = await aylin.get(`/api/boards/${id}/votes`, votesSchema);
    const [object] = await objectsOn(id);
    expect(items).toHaveLength(expected);
    expect(items.map(({ result }) => result?.ranking)).toEqual(
      items.map(() => [{ object: object?.id, votes: 2 }]),
    );
  },
);
