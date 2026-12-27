import { randomUUID } from 'node:crypto';
import { access, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  boardDocumentSchema,
  boardVersionSchema,
  emptyTextField,
  insertedTemplateSchema,
  kinds,
  limits,
  ownTemplatePageSchema,
  ownTemplateSchema,
  plainText,
  problemSchema,
  voteInfoSchema,
  type BoardObject,
  type Id,
  type NewObject,
  type NoteProps,
  type OwnTemplate,
  type TemplateAudience,
} from '@zukumi/model';
import { newTextField } from '@zukumi/model/text';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { connect } from '../src/database/database.ts';
import { Documents } from '../src/document/documents.ts';
import { BoardFiles } from '../src/keeper/board-files.ts';
import { executeNextOrder } from '../src/keeper/execute-orders.ts';
import { Media } from '../src/media/media.ts';
import { mebibyte } from '../src/media/storage-usage.ts';
import { insertPart } from '../src/withheld/withheld-store.ts';
import { richText, textOf } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { asKeeper, tablesWith } from './support/keeper.ts';
import { pictures } from './support/pictures.ts';
import { beginRound } from './support/running-round.ts';
import { accountOf, startServer, type Person, type TestServer } from './support/server.ts';
import { commentsOf, saying, startThread } from './support/talk.ts';

const personal: TemplateAudience = { type: 'personal' };
let server: TestServer;
/** Owns the boards. */
let aylin: Client;
/** A member like Aylin. */
let emil: Client;
/** Owns the organization. */
let mira: Client;
/** Guest of the organization. */
let lotte: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, emil, mira, lotte] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('emil'),
    server.signIn('mira'),
    server.signIn('lotte'),
  ]);
});

beforeEach(() => {
  // Otherwise all tests together would save too often within one minute.
  server.advanceTime(60_000);
});

afterAll(async () => {
  await server.close();
});

async function put(board: Id, ...objects: NewObject[]): Promise<void> {
  await server.app.get(Documents).change(board, async () => ({
    operations: objects.map((object) => ({ op: 'put', object })),
    result: null,
  }));
}

function note(id: Id, text: string, more: Partial<NoteProps> = {}): NewObject {
  const place = { x: 0, y: 0, order: 'V00001', author: accountOf('aylin') };
  const props = { ...kinds.note.defaults(), ...place, ...more };
  return { id, kind: 'note', props, texts: { text: newTextField(id, richText(text)) } };
}

function frame(id: Id): NewObject {
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000' };
  return { id, kind: 'frame', props, texts: { text: emptyTextField(id) } };
}

async function boardWith(...texts: string[]): Promise<Id> {
  const board = await aylin.createBoard();
  await put(board, ...texts.map((text) => note(randomUUID(), text)));
  return board;
}

interface Choice {
  readonly frame?: Id;
  readonly name?: string;
  readonly audience?: TemplateAudience;
  readonly key?: Id;
}

function save(
  client: Client,
  board: Id,
  { frame: only, name = 'Plans', audience = personal, key = randomUUID() }: Choice = {},
) {
  return client.request('POST', '/api/own-templates', {
    headers: { 'idempotency-key': key },
    body: { board, frame: only ?? null, name, audience },
  });
}

async function saved(client: Client, board: Id, choice?: Choice): Promise<OwnTemplate> {
  return ownTemplateSchema.parse((await save(client, board, choice)).body);
}

async function namesFor(client: Client): Promise<string[]> {
  const { items } = await client.get('/api/own-templates', ownTemplatePageSchema);
  return items.map(({ name }) => name);
}

function insert(client: Client, board: Id, template: Id, key: Id = randomUUID()) {
  return client.request('POST', `/api/boards/${board}/own-templates/${template}`, {
    headers: { 'idempotency-key': key },
  });
}

async function objectsOn(board: Id): Promise<BoardObject[]> {
  return (await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema)).objects;
}

async function textsOn(board: Id): Promise<string[]> {
  return (await objectsOn(board)).map((object) => plainText(textOf(object).content)).toSorted();
}

async function createTeam(...members: Person[]): Promise<Id> {
  const { body } = await aylin.request('POST', '/api/teams', {
    body: { name: 'Club', color: 'ocean', sign: 'leaf' },
  });
  const { id } = body as { id: Id };
  for (const member of members) {
    const path = `/api/teams/${id}/members/${accountOf(member)}`;
    await aylin.request('PUT', path, { body: { role: 'member' } });
  }
  return id;
}

async function addPicture(
  board: Id,
  [format, content]: readonly ['png' | 'jpeg', Buffer] = ['png', pictures.png],
): Promise<Id> {
  const media = randomUUID();
  await fetch(new URL(`/api/boards/${board}/media/${media}`, server.url), {
    method: 'PUT',
    headers: { cookie: aylin.cookie, origin: server.url, 'content-type': `image/${format}` },
    body: new Uint8Array(content),
  });
  const props = { ...kinds.image.defaults(), x: 0, y: 0, order: 'V00002', media };
  await put(board, { id: randomUUID(), kind: 'image', props, texts: {} });
  return media;
}

async function hasFilesOf(place: Id): Promise<boolean> {
  return access(join(server.mediaDirectory, place)).then(
    () => true,
    () => false,
  );
}

it('BRD-06 AK3: with a board saved for oneself should put the same contents on another board', async () => {
  const template = await saved(aylin, await boardWith('Wood', 'Glue'));
  const other = await boardWith('Already here');

  const { status, body } = await insert(aylin, other, template.id);

  expect(status).toBe(201);
  expect(insertedTemplateSchema.parse(body).objects).toHaveLength(2);
  expect(await textsOn(other)).toEqual(['Already here', 'Glue', 'Wood']);
});

it('BRD-06 AK3: with only a frame saved should take what is in it and nothing else', async () => {
  const board = await boardWith('Outside');
  const around = randomUUID();
  await put(board, frame(around), note(randomUUID(), 'Inside', { parent: around }));
  const template = await saved(aylin, board, { frame: around });
  const other = await aylin.createBoard();

  await insert(aylin, other, template.id);

  expect(await textsOn(other)).toEqual(['', 'Inside']);
});

it('BRD-06 AK4: with notes of somebody should keep neither who has written nor who is assigned', async () => {
  const board = await aylin.createBoard();
  const id = randomUUID();
  await put(board, note(id, 'Wood', { assignee: accountOf('emil') }));

  const { id: template } = await saved(aylin, board);

  const row = await server.database
    .selectFrom('template')
    .select(['objects', 'preview'])
    .where('id', '=', template)
    .executeTakeFirstOrThrow();
  expect(JSON.stringify(row)).not.toContain(accountOf('aylin'));
  expect(JSON.stringify(row)).not.toContain(accountOf('emil'));
  expect(JSON.stringify(row)).not.toContain(id);
});

it('BRD-06 AK4: with comments and votes on the board should take neither along', async () => {
  const board = await aylin.createBoard();
  const id = randomUUID();
  await put(board, note(id, 'Wood'));
  await startThread(aylin, board, saying('Zwickelfalter'), { type: 'object', object: id });
  const started = await aylin.request('POST', `/api/boards/${board}/votes`, {
    body: {
      ...{ question: 'Wurzelbold?', perPerson: 3, perObject: 1, guestsMayVote: true },
      ...{ frame: null, durationMs: null, endsAt: null },
    },
  });
  const vote = voteInfoSchema.parse(started.body).id;
  await aylin.request('PUT', `/api/boards/${board}/votes/${vote}/choices/${id}`, {
    body: { votes: 1 },
  });
  const other = await aylin.createBoard();

  const template = await saved(aylin, board);

  await insert(aylin, other, template.id);
  const votes = await aylin.request('GET', `/api/boards/${other}/votes`);
  expect(await textsOn(other)).toEqual(['Wood']);
  expect((await commentsOf(aylin, other)).threads).toEqual([]);
  expect(votes.body).toMatchObject({ items: [] });
  expect(await tablesWith(server.database, 'Zwickelfalter')).toContain('comment');
  expect(await tablesWith(server.database, 'Zwickelfalter')).not.toContain('template');
  expect(await tablesWith(server.database, 'Wurzelbold')).toContain('vote');
  expect(await tablesWith(server.database, 'Wurzelbold')).not.toContain('template');
});

it('BRD-06 AK4: with something deleted or hidden should not take it along', async () => {
  const board = await boardWith('Open');
  const [deleted, hidden] = [randomUUID(), randomUUID()];
  await put(board, note(deleted, 'Zwirbelkranz'), note(hidden, 'Quandelbirne'));
  await server.app.get(Documents).change(board, async () => ({
    operations: [{ op: 'delete', object: deleted }],
    result: null,
  }));
  // As if hiding had only just begun: known as hidden, but still in the document.
  await insertPart(server.database, board, {
    ...{ id: hidden, type: 'object', hiddenBy: accountOf('aylin'), seq: 2 },
    objects: (await objectsOn(board)).filter(({ id }) => id === hidden),
    ...{ detached: [], secretPictures: [] },
  });
  const known = await tablesWith(server.database, 'Quandelbirne');

  const { objects } = await saved(aylin, board);

  expect(objects.map((object) => plainText(textOf(object).content))).toEqual(['Open']);
  expect(known).toContain('withheld_object');
  expect(await tablesWith(server.database, 'Zwirbelkranz')).not.toContain('template');
  expect(await tablesWith(server.database, 'Quandelbirne')).not.toContain('template');
});

it('WRK-04 AK8: with a round going on should pause saving', async () => {
  const board = await boardWith('Open');
  await beginRound(server, board);

  const { status, body } = await save(aylin, board);

  expect([status, problemSchema.parse(body).code]).toEqual([409, 'round_running']);
});

it.each(['view', 'comment', 'edit'] as const)(
  'BRD-06 AK3: with the right to %s should not save the board',
  async (right) => {
    const board = await boardWith('Wood');
    await aylin.share(board, accountOf('emil'), right);

    const { status } = await save(emil, board);

    expect(status).toBe(403);
  },
);

it('BRD-06 AK3: with full access should let somebody save the board of another', async () => {
  const board = await boardWith('Wood');
  await aylin.share(board, accountOf('emil'), 'full');

  const { status } = await save(emil, board);

  expect(status).toBe(201);
});

it('ZUG-10 AK5: with a reason for an hour should not let the administration save the board', async () => {
  const team = await createTeam();
  const { body } = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project: null } },
  });
  const board = (body as { id: Id }).id;
  await put(board, note(randomUUID(), 'Wood'));
  await mira.request('POST', `/api/boards/${board}/reason`, { body: { reason: 'security' } });

  const { status } = await save(mira, board);

  expect(status).toBe(403);
});

it('BRD-06 AK3: with an account of a guest should save nothing, even with an entry for full access', async () => {
  const [board, name] = [await boardWith('Wood'), randomUUID()];
  await aylin.share(board, accountOf('lotte'), 'edit');
  await server.database
    .updateTable('board_access')
    .set({ access_right: 'full' })
    .where('board_id', '=', board)
    .where('account_id', '=', accountOf('lotte'))
    .execute();

  const { status } = await save(lotte, board, { name });

  expect(status).toBe(403);
  expect(await tablesWith(server.database, name)).not.toContain('template');
});

it('BRD-06 AK3: with a template for oneself should show it to nobody else', async () => {
  const name = randomUUID();
  const { id } = await saved(aylin, await boardWith('Wood'), { name });
  const board = await emil.createBoard();

  const { status } = await insert(emil, board, id);

  expect(status).toBe(404);
  expect(await namesFor(emil)).not.toContain(name);
  expect(await namesFor(mira)).not.toContain(name);
});

it('BRD-06 AK3: with a template for the team should show it to its members only', async () => {
  const name = randomUUID();
  const team = await createTeam('emil');

  await saved(aylin, await boardWith('Wood'), { name, audience: { type: 'team', team } });

  expect(await namesFor(emil)).toContain(name);
  expect(await namesFor(mira)).not.toContain(name);
});

it('BRD-06 AK3: with a team of others should not save a template for it', async () => {
  const team = await createTeam();
  const board = await emil.createBoard();

  const { status } = await save(emil, board, { audience: { type: 'team', team } });

  expect(status).toBe(404);
});

it('BRD-06 AK3: with the organization should let only its administration save, and all but guests see it', async () => {
  const [board, name] = [await mira.createBoard(), randomUUID()];
  await put(board, note(randomUUID(), 'Wood'));
  const audience: TemplateAudience = { type: 'organization' };

  const refused = await save(aylin, await boardWith('Wood'), { audience });
  await saved(mira, board, { name, audience });

  expect(refused.status).toBe(403);
  expect(await namesFor(emil)).toContain(name);
  expect(await namesFor(lotte)).toEqual([]);
});

it.each([
  ['the one who has made it', 'emil', 204],
  ['the owner of the team', 'aylin', 204],
  ['another member', 'jonas', 403],
  ['somebody else', 'mira', 404],
] as const)(
  'BRD-06 AK3: with %s deleting a template of the team should answer as it is due',
  async (_case, person, expected) => {
    const team = await createTeam('emil', 'jonas');
    const board = await emil.createBoard();
    await put(board, note(randomUUID(), 'Wood'));
    const { id } = await saved(emil, board, { audience: { type: 'team', team } });

    const { status } = await (
      await server.signIn(person)
    ).request('DELETE', `/api/own-templates/${id}`);

    expect(status).toBe(expected);
  },
);

it.each([
  ['another administrator', 'jonas', 204, false],
  ['a member', 'emil', 403, true],
  ['a guest', 'lotte', 404, true],
] as const)(
  'BRD-06 AK3: with %s deleting a template of the organization should answer as it is due',
  async (_case, person, expected, isLeft) => {
    const [board, name] = [await mira.createBoard(), randomUUID()];
    await put(board, note(randomUUID(), 'Wood'));
    const { id } = await saved(mira, board, { name, audience: { type: 'organization' } });
    const client = await server.signIn(person);

    const { status } = await client.request('DELETE', `/api/own-templates/${id}`);

    expect(status).toBe(expected);
    expect((await namesFor(aylin)).includes(name)).toBe(isLeft);
  },
);

it('VWC-01 AK1: with templates deleted should record by id those that others could use', async () => {
  const team = await createTeam('emil');
  const [ofMira, ofEmil] = [await mira.createBoard(), await emil.createBoard()];
  for (const board of [ofMira, ofEmil]) await put(board, note(randomUUID(), 'Wood'));
  const mine = await saved(mira, ofMira);
  const forAll = await saved(mira, ofMira, { audience: { type: 'organization' } });
  const forTeam = await saved(emil, ofEmil, { audience: { type: 'team', team } });
  await mira.request('DELETE', `/api/own-templates/${mine.id}`);
  await mira.request('DELETE', `/api/own-templates/${forAll.id}`);
  await emil.request('DELETE', `/api/own-templates/${forTeam.id}`);

  const events = await server.database
    .selectFrom('audit_event')
    .select(['actor_id', 'target_type', 'target_id', 'before', 'after'])
    .where('action', '=', 'template.deleted')
    .where(sql<Id>`before ->> 'id'`, 'in', [mine.id, forAll.id, forTeam.id])
    .orderBy('happened_at')
    .execute();

  expect(events).toMatchObject([
    {
      ...{ actor_id: accountOf('mira'), target_type: 'organization' },
      ...{ before: { type: 'template', id: forAll.id }, after: null },
    },
    {
      ...{ actor_id: accountOf('emil'), target_type: 'team', target_id: team },
      ...{ before: { type: 'template', id: forTeam.id }, after: null },
    },
  ]);
});

it('BRD-06 AK3: with a repeated request should save one template only', async () => {
  const [board, key, name] = [await boardWith('Wood'), randomUUID(), randomUUID()];

  const answers = await Promise.all([1, 2, 3].map(() => saved(aylin, board, { key, name })));

  expect(new Set(answers.map(({ id }) => id)).size).toBe(1);
  expect((await namesFor(aylin)).filter((each) => each === name)).toHaveLength(1);
});

it('BRD-06 AK3: with an empty board should have nothing to save', async () => {
  const { status } = await save(aylin, await aylin.createBoard());

  expect(status).toBe(400);
});

it('BRD-06 AK3: with as many templates as somebody can have should say so', async () => {
  const board = await emil.createBoard();
  await put(board, note(randomUUID(), 'Wood'));
  const { id } = await saved(emil, board);
  const { organization_id: organization } = await server.database
    .selectFrom('template')
    .select('organization_id')
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  await server.database
    .insertInto('template')
    .values(
      Array.from({ length: limits.templatesPerAudience }, () => ({
        id: randomUUID(),
        organization_id: organization,
        owner_id: accountOf('emil'),
        team_id: null,
        created_by: accountOf('emil'),
        creation_key: randomUUID(),
        created_at: new Date(),
        name: 'Many',
        objects: '[]',
        preview: '[]',
        steps: '[]',
      })),
    )
    .execute();

  const { status, body } = await save(emil, board);

  await server.database.deleteFrom('template').where('name', '=', 'Many').execute();
  expect([status, problemSchema.parse(body).code]).toEqual([409, 'too_many_templates']);
});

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

/** Pretends that pictures take all the space the organization has, as long as the action runs. */
async function withFullStorage<T>(board: Id, action: () => Promise<T>): Promise<T> {
  const id = randomUUID();
  const limitTo = (organization_megabytes: number) =>
    server.database.updateTable('organization').set({ organization_megabytes }).execute();
  await limitTo(1);
  await server.database
    .insertInto('media')
    .values({
      ...{ id, board_id: board, type: 'image/png', width: 1, height: 1, bytes: mebibyte },
      ...{ sha256: Buffer.alloc(32), created_at: new Date() },
    })
    .execute();
  try {
    return await action();
  } finally {
    await server.database.deleteFrom('media').where('id', '=', id).execute();
    await limitTo(20_480);
  }
}

/** Names of the files of a board, whether a picture knows them or not. */
function filesOf(board: Id): Promise<string[]> {
  return readdir(join(server.mediaDirectory, board)).catch(() => []);
}

it.each([
  ['a round going on', 409, 'round_running', (board: Id) => beginRound(server, board)],
  ['no room for its objects', 507, 'quota_exceeded', () => limitObjects(1)],
] as const)(
  'B8: with %s should leave no picture of a refused template',
  async (_case, status, code, prepare) => {
    const source = await boardWith('Wood');
    await addPicture(source);
    const template = await saved(aylin, source);
    const board = await aylin.createBoard();
    await prepare(board);

    const answer = await insert(aylin, board, template.id);

    await limitObjects(20_000);
    expect([answer.status, problemSchema.parse(answer.body).code]).toEqual([status, code]);
    expect(await filesOf(board)).toEqual([]);
  },
);

async function limitObjects(board_objects: number): Promise<void> {
  await server.database.updateTable('organization').set({ board_objects }).execute();
}

it('B8: with two templates at once and room for one should take one and leave no file of the other', async () => {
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

  expect(answers.map(({ status }) => status).toSorted()).toEqual([201, 507]);
  expect(await filesOf(board)).toHaveLength(1);
});

it('BRD-06 AK3: with the file gone before the pictures are on the board should bring it once more', async () => {
  const source = await aylin.createBoard();
  await addPicture(source);
  const template = await saved(aylin, source);
  const board = await aylin.createBoard();
  const { id: picture } = await server.database
    .selectFrom('template_media')
    .select('id')
    .where('template_id', '=', template.id)
    .executeTakeFirstOrThrow();
  const copy = randomUUID();

  await server.app
    .get(Media)
    .copyFromTemplate(template.id, board, new Map([[picture, copy]]), async (add) => {
      // This is what a refused upload of the same picture does.
      await rm(join(server.mediaDirectory, board), { recursive: true });
      await server.database.transaction().execute(add);
    });

  const answer = await fetch(new URL(`/api/boards/${board}/media/${copy}`, server.url), {
    headers: { cookie: aylin.cookie },
  });
  await answer.arrayBuffer();
  expect(answer.status).toBe(200);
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

/** Lets the keeper do what is due by then, and names what still has pictures. */
async function placesAfter(hours: number): Promise<string[]> {
  const then = new Date(Date.now() + hours * 60 * 60_000);
  const files = new BoardFiles(server.mediaDirectory);
  const keeper = connect(asKeeper(server.databaseUrl));
  const failures: unknown[] = [];
  for (;;) {
    const executed = await executeNextOrder(keeper, files, then);
    if (executed === null) break;
    failures.push(executed.failure);
  }
  await keeper.destroy();
  expect(failures.filter((failure) => failure !== null)).toEqual([]);
  return files.boards();
}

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
  expect(await filesOf(board)).toEqual([]);
});

it('WRK-13 AK2: with a picture that is hidden elsewhere on the board should not take it into a template', async () => {
  const board = await aylin.createBoard();
  const media = await addPicture(board);
  await insertPart(server.database, board, {
    ...{ id: randomUUID(), type: 'object', hiddenBy: accountOf('aylin'), seq: 2 },
    ...{ objects: [], detached: [], secretPictures: [media] },
  });

  const { id } = await saved(aylin, board);

  const pictures = await server.database
    .selectFrom('template_media')
    .select('id')
    .where('template_id', '=', id)
    .execute();
  expect(pictures).toEqual([]);
  expect(await hasFilesOf(id)).toBe(false);
});

interface Target {
  readonly audience: TemplateAudience;
  /** Takes away the right to give templates to these people. */
  readonly lose: () => Promise<unknown>;
}

const targets: [string, number, () => Promise<Target>][] = [
  [
    'removed from the team',
    404,
    async () => {
      const team = await createTeam('emil');
      const path = `/api/teams/${team}/members/${accountOf('emil')}`;
      return { audience: { type: 'team', team }, lose: () => aylin.request('DELETE', path) };
    },
  ],
  [
    'no longer an administrator',
    403,
    async () => {
      const path = `/api/organization/accounts/${accountOf('emil')}`;
      await mira.request('PATCH', path, { body: { role: 'admin' } });
      const lose = () => mira.request('PATCH', path, { body: { role: 'member' } });
      return { audience: { type: 'organization' }, lose };
    },
  ],
];

it.each(targets)(
  'BRD-06 AK3: with somebody %s while the pictures are copied should not save the template there',
  async (_case, expected, arrange) => {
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

it('SVE-03 AK1: with a template inserted should keep the board as a version like after any change', async () => {
  const template = await saved(aylin, await boardWith('Wood'));
  const board = await aylin.createBoard();
  await insert(aylin, board, template.id);

  const { body } = await aylin.request('POST', `/api/boards/${board}/versions`, {
    body: { name: 'With the template' },
  });

  expect(boardVersionSchema.parse(body).name).toBe('With the template');
});
