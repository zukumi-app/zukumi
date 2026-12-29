import { boardDocumentSchema, plainText, type Id } from '@zukumi/model';
import {
  insertedTemplateSchema,
  problemSchema,
  templateListSchema,
  templateOffersSchema,
  templatePreviewSchema,
  workshopStateSchema,
  type InsertedTemplate,
} from '@zukumi/model/service';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { templateKeys } from '../src/templates/catalogue.ts';
import { newNote, newText, textOf, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { beginRound } from './support/running-round.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const announcementMs = 5_000;
/** Countdown and the time for last versions. */
const untilRevealMs = 6_000;
let server: TestServer;
/** Owns the boards. */
let aylin: Client;
/** May edit. */
let jonas: Client;
/** Has the role of a guest and may edit, but not moderate. */
let lotte: Client;
/** May only view. */
let emil: Client;

beforeAll(async () => {
  server = await startServer();
  [aylin, jonas, lotte, emil] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('jonas'),
    server.signIn('lotte'),
    server.signIn('emil'),
  ]);
});

afterAll(async () => {
  await server.close();
});

async function openBoard(): Promise<Id> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('lotte'), 'edit');
  await aylin.share(board, accountOf('emil'), 'view');
  return board;
}

function insert(client: Client, board: Id, template = 'retrospective', key: Id = randomUUID()) {
  return client.request('POST', `/api/boards/${board}/templates/${template}`, {
    headers: { 'idempotency-key': key },
  });
}

async function inserted(
  client: Client,
  board: Id,
  template?: string,
  key?: Id,
): Promise<InsertedTemplate> {
  const { body } = await insert(client, board, template, key);
  return insertedTemplateSchema.parse(body);
}

function documentOf(board: Id) {
  return emil.get(`/api/boards/${board}/document`, boardDocumentSchema);
}

function stateOf(board: Id) {
  return emil.get(`/api/boards/${board}/workshop`, workshopStateSchema);
}

function agendaOf(board: Id) {
  return stateOf(board).then(({ agenda }) => agenda);
}

it.each([
  ['en', 'Retrospective'],
  ['de', 'Rückblick'],
])('BRD-06 AK1: with the language %s should list every template', async (language, name) => {
  const { templates } = await emil.get(
    `/api/template-offers?language=${language}`,
    templateOffersSchema,
  );

  expect(templates.map(({ key }) => key)).toEqual(templateKeys);
  expect(templates[0]?.name).toBe(name);
  expect(templates.every(({ picture }) => picture.layers.length > 0)).toBe(true);
});

it('with an unknown language should refuse the list', async () => {
  const { status } = await emil.request('GET', '/api/template-offers?language=xx');

  expect(status).toBe(400);
});

it('BRD-06 AK1: with a template chosen should show everything it would put on a board', async () => {
  const { objects } = await emil.get(
    '/api/template-offers/kanban?language=en',
    templatePreviewSchema,
  );

  expect(objects.map(({ kind }) => kind)).toEqual(expect.arrayContaining(['frame', 'kanban']));
});

it('ZUS-06 AK1: with a tab from before an update should offer no templates that are gone', async () => {
  const board = await openBoard();

  const list = await emil.get('/api/templates?language=en', templateListSchema);
  const { status } = await insert(jonas, board, 'quarter');

  expect(list).toEqual({ templates: [] });
  expect(status).toBe(404);
});

it('WRK-04 AK8: with a round running should not add open notes with a template', async () => {
  const board = await openBoard();
  await beginRound(server, board);

  const { status, body } = await insert(jonas, board, 'kanban');

  expect([status, problemSchema.parse(body).code]).toEqual([409, 'round_running']);
  expect((await documentOf(board)).objects).toEqual([]);
});

it('with a template added before the round should still answer the same request', async () => {
  const board = await openBoard();
  const key = randomUUID();
  const first = await inserted(jonas, board, 'kanban', key);
  await beginRound(server, board);

  const second = await inserted(jonas, board, 'kanban', key);

  expect(second).toEqual(first);
});

it.each(templateKeys)('BRD-06 AK2: with "%s" should put it on the board at once', async (key) => {
  const board = await openBoard();

  const { objects } = await inserted(jonas, board, key);

  const document = await documentOf(board);
  expect(document.seq).toBe(1);
  expect(document.objects.map(({ id }) => id).toSorted()).toEqual(objects.toSorted());
});

it('BRD-06 AK2: with content on the board should leave it where it is', async () => {
  const board = await openBoard();
  const note = randomUUID();
  const connection = await LiveConnection.join(aylin, board);
  connection.send({
    type: 'transactions',
    transactions: [transaction(newNote(note, { x: 300, y: 50 }))],
  });
  await connection.next('results');
  connection.socket.terminate();

  const { area } = await inserted(jonas, board);

  const { objects } = await documentOf(board);
  expect(objects.find(({ id }) => id === note)?.props).toMatchObject({ x: 300, y: 50 });
  expect(area).toMatchObject({ x: 700, y: 50 });
});

it('BRD-06 AK2: with a template twice should share no id between the two', async () => {
  const board = await openBoard();
  const first = await inserted(jonas, board, 'swot');

  const second = await inserted(jonas, board, 'swot');

  const ids = [...first.objects, ...second.objects];
  expect(new Set(ids).size).toBe(ids.length);
});

it('BRD-06 AK2: with a template should let people write in its texts', async () => {
  const board = await openBoard();
  await insert(jonas, board, 'swot');
  const { objects } = await documentOf(board);
  const example = objects.find(({ kind }) => kind === 'shape');
  if (example === undefined) throw new Error('The template has no shape');
  const connection = await LiveConnection.join(jonas, board);

  connection.send({
    type: 'transactions',
    transactions: [transaction(newText(example.id, 'Our question', textOf(example)))],
  });

  const { results } = await connection.next('results');
  connection.socket.terminate();
  const changed = (await documentOf(board)).objects.find(({ id }) => id === example.id);
  expect(results).toMatchObject([{ status: 'accepted' }]);
  expect(plainText(textOf(changed).content)).toBe('Our question');
});

it.each([
  ['full access', () => aylin, true],
  ['the right to edit', () => jonas, false],
])(
  'BRD-06 AK5: with %s should protect the frames or only lock them',
  async (...[, who, isProtected]) => {
    const board = await openBoard();

    await insert(who(), board, 'swot');

    const { objects } = await documentOf(board);
    const frames = objects.filter(({ kind }) => kind === 'frame');
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every(({ props }) => props.locked)).toBe(true);
    expect(objects.some(({ props }) => props.protected)).toBe(isProtected);
  },
);

it('BRD-06 AK5: with the right to edit should be able to take the own template back', async () => {
  const board = await openBoard();
  const { objects } = await inserted(jonas, board, 'swot');
  const connection = await LiveConnection.join(jonas, board);

  connection.send({
    type: 'transactions',
    transactions: [transaction(...objects.map((object) => ({ op: 'delete', object }) as const))],
  });

  const { results } = await connection.next('results');
  connection.socket.terminate();
  expect(results).toMatchObject([{ status: 'accepted' }]);
  expect((await documentOf(board)).objects).toEqual([]);
});

it('BRD-06 AK5, ZFL-09 AK2: with somebody who may edit should keep protected frames as they are', async () => {
  const board = await openBoard();
  await insert(aylin, board, 'swot');
  const { objects } = await documentOf(board);
  const frame = objects.find(({ kind }) => kind === 'frame')?.id ?? '';
  const connection = await LiveConnection.join(jonas, board);

  connection.send({
    type: 'transactions',
    transactions: [transaction({ op: 'delete', object: frame })],
  });

  const { results } = await connection.next('results');
  connection.socket.terminate();
  expect(results).toMatchObject([{ status: 'rejected', reason: 'protected' }]);
});

it('with the same request twice should add the template once and answer the same', async () => {
  const board = await openBoard();
  const key = randomUUID();
  const first = await inserted(jonas, board, 'swot', key);

  const second = await inserted(jonas, board, 'swot', key);

  const [{ objects }, { steps }] = await Promise.all([documentOf(board), agendaOf(board)]);
  expect(second).toEqual(first);
  expect(objects).toHaveLength(first.objects.length);
  expect(steps).toHaveLength(4);
});

it('with the same request twice at once should add the template once', async () => {
  const board = await openBoard();
  const key = randomUUID();

  const answers = await Promise.all([
    inserted(jonas, board, 'swot', key),
    inserted(jonas, board, 'swot', key),
  ]);

  const { objects } = await documentOf(board);
  expect(answers[0]).toEqual(answers[1]);
  expect(objects).toHaveLength(answers[0].objects.length);
});

it('with the id of another change as key should refuse the template', async () => {
  const board = await openBoard();
  const note = randomUUID();
  const connection = await LiveConnection.join(jonas, board);
  const [create, move] = [
    transaction(newNote(note)),
    transaction({ op: 'set', object: note, props: { x: 10 } }),
  ];
  connection.send({ type: 'transactions', transactions: [create, move] });
  await connection.next('results');
  connection.socket.terminate();

  const { status } = await insert(jonas, board, 'swot', move.id);

  expect(status).toBe(409);
  expect((await documentOf(board)).objects).toHaveLength(1);
});

it('with no key should refuse the template', async () => {
  const board = await openBoard();

  const { status } = await jonas.request('POST', `/api/boards/${board}/templates/swot`);

  expect(status).toBe(400);
});

it('BRD-06 AK1, SPR-03: with a board in another language should use the language of the board', async () => {
  const board = await openBoard();
  await aylin.request('PATCH', `/api/boards/${board}`, {
    headers: { 'if-match': '"1"' },
    body: { language: 'de' },
  });

  await insert(jonas, board);

  const { objects } = await documentOf(board);
  const texts = objects.flatMap((object) =>
    Object.values(object.texts).map(({ content }) => plainText(content)),
  );
  expect(texts).toContain('Gut gelaufen');
});

it('WRK-02 AK4: with a template should bring its agenda, behind the one there is', async () => {
  const board = await openBoard();
  await insert(jonas, board, 'icebreaker');
  const before = await agendaOf(board);

  const { hasAgenda, objects } = await inserted(jonas, board, 'retrospective');

  const { steps, current } = await agendaOf(board);
  expect(hasAgenda).toBe(true);
  expect(current).toBeNull();
  expect(steps.slice(0, before.steps.length)).toEqual(before.steps);
  const added = steps.slice(before.steps.length);
  expect(added.map(({ activity }) => activity.type)).toEqual(['hidden', 'open', 'vote', 'open']);
  expect(added.every(({ frame }) => frame !== null && objects.includes(frame))).toBe(true);
});

/** Shows the notes of the round that has just been announced, and waits until everybody sees them. */
async function finishRound(board: Id): Promise<void> {
  const running = await stateOf(board);
  server.advanceTime(announcementMs);
  const { status } = await aylin.request(
    'POST',
    `/api/boards/${board}/rounds/${running.round?.id ?? ''}/reveal`,
  );
  if (status !== 200) throw new Error('The round goes on');
  server.advanceTime(untilRevealMs);
  await vi.waitUntil(async () => (await stateOf(board)).round?.shownAt !== null, {
    timeout: 10_000,
  });
  // They are shown a moment after that.
  server.advanceTime(announcementMs);
}

it('WRK-02 AK4: with nobody else there should lead through the whole agenda of a template with a hidden step', async () => {
  const board = await openBoard();
  await insert(aylin, board, 'retrospective');
  const { steps } = await agendaOf(board);
  const seen: { status: number; current: Id | null; hasRound: boolean; hasVote: boolean }[] = [];

  for (const from of [null, ...steps.map(({ id }) => id)]) {
    const { status } = await aylin.request('POST', `/api/boards/${board}/workshop/agenda/next`, {
      body: { from, center: { x: 0, y: 0 } },
    });
    const { agenda, round, vote } = await stateOf(board);
    // Without a round or a vote there is no such value at all.
    const hasRound = round?.shownAt === null;
    const hasVote = vote?.result === null;
    seen.push({ status, current: agenda.current, hasRound, hasVote });
    if (hasRound) await finishRound(board);
  }

  expect(steps.map(({ activity }) => activity.type)).toContain('hidden');
  expect(seen).toEqual([
    ...steps.map(({ id, activity: { type } }) => ({
      status: 200,
      current: id,
      hasRound: type === 'hidden',
      hasVote: type === 'vote',
    })),
    { status: 200, current: null, hasRound: false, hasVote: false },
  ]);
});

it('WRK-01 AK1: with somebody who may not moderate should leave the agenda alone', async () => {
  const board = await openBoard();

  const { hasAgenda, objects } = await inserted(lotte, board);

  expect(hasAgenda).toBe(false);
  expect(objects.length).toBeGreaterThan(0);
  expect((await agendaOf(board)).steps).toEqual([]);
});

it.each([
  ['an unknown template', () => jonas, 'party', 404],
  ['somebody who may only view', () => emil, 'swot', 403],
])('with %s should answer accordingly', async (...[, who, key, status]) => {
  const board = await openBoard();

  const answer = await insert(who(), board, key);

  expect(answer.status).toBe(status);
});

it('ZUG-10 AK2: with no access should answer as if there was no board', async () => {
  const board = await aylin.createBoard();

  const { status } = await insert(emil, board);

  expect(status).toBe(404);
});
