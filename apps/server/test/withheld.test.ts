import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  boardPreviewSchema,
  kinds,
  ownVotesSchema,
  problemSchema,
  PROTOCOL_VERSION,
  withheldListSchema,
  workshopStateSchema,
  type Id,
  type Operation,
  type TransactionResult,
} from '@zukumi/model';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { newNote, newText, transaction } from './support/changes.ts';
import type { Answer, Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { pictures } from './support/pictures.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const area = { x: 0, y: 0, width: 800, height: 600 };
const secret = 'Quorvex blimsaat';
let first: TestServer;
let second: TestServer;
/** Owns the boards. */
let aylin: Client;
/** Moderates and hides, on the second instance. */
let jonas: Client;
/** May edit as well. */
let mira: Client;
/** May only view, on the second instance. */
let emil: Client;
let opened: LiveConnection[] = [];

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  [aylin, jonas, mira, emil] = await Promise.all([
    first.signIn('aylin'),
    second.signIn('jonas'),
    first.signIn('mira'),
    second.signIn('emil'),
  ]);
});

beforeEach(() => {
  // Requests are limited by the minute.
  for (const server of [first, second]) server.advanceTime(60_000);
});

afterEach(async () => {
  for (const { socket } of opened) socket.terminate();
  await Promise.all(opened.map(({ closed }) => closed));
  opened = [];
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

async function join(client: Client, board: Id): Promise<LiveConnection> {
  const connection = await LiveConnection.join(client, board);
  opened.push(connection);
  return connection;
}

async function change(
  client: Client,
  board: Id,
  ...operations: Operation[]
): Promise<TransactionResult | undefined> {
  const connection = await join(client, board);
  connection.send({ type: 'transactions', transactions: [transaction(...operations)] });
  const { results } = await connection.next('results');
  return results[0];
}

function newFrame(object: Id): Operation {
  const { isVeiled: _, ...defaults } = kinds.frame.defaults();
  return {
    op: 'create',
    object,
    kind: 'frame',
    props: { ...defaults, ...area, order: 'V00000' },
  };
}

/** A frame with a title and two notes, one of them with the secret. */
async function boardWithFrame() {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('mira'), 'edit');
  await aylin.share(board, accountOf('emil'), 'view');
  const [frame, note, other] = [randomUUID(), randomUUID(), randomUUID()];
  await change(
    aylin,
    board,
    newFrame(frame),
    newText(frame, 'Solution'),
    newNote(note, { x: 100, y: 100, parent: frame }),
    newText(note, secret),
    newNote(other, { x: 400, y: 100, parent: frame }),
  );
  return { board, frame, note, other };
}

function hide(client: Client, board: Id, frame: Id) {
  return client.request('POST', `/api/boards/${board}/frames/${frame}/hide`);
}

function show(client: Client, board: Id, frame: Id) {
  return client.request('POST', `/api/boards/${board}/frames/${frame}/show`);
}

function documentFor(client: Client, board: Id) {
  return client.get(`/api/boards/${board}/document`, boardDocumentSchema);
}

function listFor(client: Client, board: Id) {
  return client.get(`/api/boards/${board}/withheld`, withheldListSchema);
}

async function withheldFor(client: Client, board: Id) {
  const { parts } = await listFor(client, board);
  return parts;
}

/** Until everybody may see what has just been shown. */
function waitUntilShown(): void {
  for (const server of [first, second]) server.advanceTime(2_000);
}

async function addPicture(board: Id): Promise<Id> {
  const picture = randomUUID();
  await fetch(new URL(`/api/boards/${board}/media/${picture}`, aylin.url), {
    method: 'PUT',
    headers: { cookie: aylin.cookie, origin: aylin.url, 'content-type': 'image/png' },
    body: new Uint8Array(pictures.png),
  });
  return picture;
}

function newImage(media: Id, parent: Id | null): Operation {
  const place = { x: 10, y: 10, order: 'V00001', parent };
  const props = { ...kinds.image.defaults(), ...place, media };
  return { op: 'create', object: randomUUID(), kind: 'image', props };
}

async function statusOfPicture(client: Client, board: Id, picture: Id): Promise<number> {
  const { status } = await fetch(new URL(`/api/boards/${board}/media/${picture}`, client.url), {
    headers: { cookie: client.cookie },
  });
  return status;
}

function startVote(board: Id, frame: Id | null) {
  const rules = { question: 'Which first?', perPerson: 1, perObject: 1, guestsMayVote: true };
  const body = { ...rules, frame, durationMs: null, endsAt: null };
  return jonas.request('POST', `/api/boards/${board}/votes`, { body });
}

function startRound(board: Id, frame: Id) {
  const settings = { durationMs: null, names: 'shown', others: 'sheets', look: null };
  const body = { ...settings, area: { type: 'frame', frame }, center: { x: 0, y: 0 } };
  return jonas.request('POST', `/api/boards/${board}/rounds`, { body });
}

function codeOf({ body }: Answer): string {
  return problemSchema.parse(body).code;
}

/** What makes up an object for people, without the numbers of its changes. */
async function contentsFor(client: Client, board: Id) {
  const { objects } = await documentFor(client, board);
  return new Map(objects.map(({ id, props, texts }) => [id, { props, texts }]));
}

it('WRK-13 AK1: with a frame hidden should show others only its title', async () => {
  const { board, frame } = await boardWithFrame();

  const { status } = await hide(jonas, board, frame);

  const { objects } = await documentFor(mira, board);
  expect(status).toBe(204);
  expect(objects.map(({ id }) => id)).toEqual([frame]);
  expect(objects[0]?.props).toMatchObject({ isVeiled: true });
  expect(JSON.stringify(objects)).toContain('Solution');
});

it('WRK-13 AK1: with a frame hidden should give its contents to two people only', async () => {
  const { board, frame, note, other } = await boardWithFrame();
  await hide(jonas, board, frame);

  const [hider, owner, editor, viewer] = await Promise.all(
    [jonas, aylin, mira, emil].map((client) => withheldFor(client, board)),
  );

  expect(hider).toMatchObject([{ id: frame, type: 'frame', hiddenBy: { id: accountOf('jonas') } }]);
  expect(hider?.[0]?.objects.map(({ id }) => id).toSorted()).toEqual([note, other].toSorted());
  expect(owner).toEqual(hider);
  expect([editor, viewer]).toEqual([[], []]);
});

it('WRK-13 AK2: with the full access withdrawn should no longer give out the contents', async () => {
  const { board, frame } = await boardWithFrame();
  await aylin.share(board, accountOf('mira'), 'full');
  await hide(jonas, board, frame);
  const before = await withheldFor(mira, board);

  await aylin.share(board, accountOf('mira'), 'edit');

  expect(before).toHaveLength(1);
  expect(await withheldFor(mira, board)).toEqual([]);
});

it('WRK-13 AK2: with an older stand should not tell how much has disappeared', async () => {
  const { board, frame, note, other } = await boardWithFrame();
  await hide(jonas, board, frame);
  const { epoch } = await documentFor(emil, board);
  const connection = await LiveConnection.open(emil, board);
  opened.push(connection);

  connection.send({ type: 'hello', protocol: PROTOCOL_VERSION, stand: { epoch, seq: 0 } });

  await connection.next('reload');
  const received = JSON.stringify(connection.messages);
  expect(connection.of('catch_up')).toEqual([]);
  expect([note, other].filter((id) => received.includes(id))).toEqual([]);
});

it('WRK-13 AK2: with a board loaded from the database should not contain the contents', async () => {
  const { board, frame, note } = await boardWithFrame();
  await hide(jonas, board, frame);
  const later = await startServer({ databaseUrl: first.databaseUrl });
  const client = await later.signIn('mira');

  const [document, preview] = await Promise.all([
    client.get(`/api/boards/${board}/document`, boardDocumentSchema),
    client.get(`/api/boards/${board}/preview`, boardPreviewSchema),
  ]);

  await later.close();
  const received = JSON.stringify([document, preview]);
  expect(received).not.toContain(secret);
  expect(received).not.toContain(note);
});

it('WRK-13 AK2: with somebody trying to bring back a hidden note should find nothing', async () => {
  const { board, frame, note } = await boardWithFrame();
  await hide(jonas, board, frame);

  const result = await change(mira, board, { op: 'restore', object: note });

  expect(result).toMatchObject({ overruled: [{ object: note, cause: 'deleted' }] });
  expect((await contentsFor(mira, board)).has(note)).toBe(false);
});

it('WRK-13 AK2: with the id of a hidden note should refuse a new object', async () => {
  const { board, frame, note } = await boardWithFrame();
  await hide(jonas, board, frame);

  const result = await change(mira, board, newNote(note));

  expect(result).toMatchObject({ status: 'rejected', reason: 'id_taken' });
});

it('WRK-13 AK3: with the board open should take the contents away within two seconds', async () => {
  const { board, frame, note, other } = await boardWithFrame();
  const observers = [await join(mira, board), await join(emil, board)];
  const startedAt = performance.now();

  await hide(jonas, board, frame);

  await Promise.all(
    observers.map((observer) =>
      observer.next('entries', ({ entries }) => {
        const deleted = entries.flatMap(({ operations }) =>
          operations.flatMap((operation) => (operation.op === 'delete' ? operation.object : [])),
        );
        return [note, other].every((id) => deleted.includes(id));
      }),
    ),
  );
  expect(performance.now() - startedAt).toBeLessThan(2_000);
});

it('WRK-13 AK4: with a hidden frame should let nobody put something into it', async () => {
  const { board, frame } = await boardWithFrame();
  await hide(jonas, board, frame);

  const result = await change(aylin, board, newNote(randomUUID(), { parent: frame }));

  expect(result).toMatchObject({ status: 'rejected', reason: 'protected' });
});

it.each<[string, (frame: Id) => Operation]>([
  ['change its title', (frame) => newText(frame, 'Something else')],
  ['move it', (frame) => ({ op: 'set', object: frame, props: { x: 500 } })],
  ['delete it', (frame) => ({ op: 'delete', object: frame })],
])('WRK-13 AK4: with a hidden frame should let nobody %s', async (_case, operationOn) => {
  const { board, frame } = await boardWithFrame();
  await hide(jonas, board, frame);
  const before = await contentsFor(mira, board);

  const result = await change(aylin, board, operationOn(frame));

  expect(result).toMatchObject({ status: 'rejected', reason: 'protected' });
  expect(await contentsFor(mira, board)).toEqual(before);
});

it('WRK-13 AK4: with a hidden note pulled out by somebody who knows it should leave it hidden', async () => {
  const { board, frame, note } = await boardWithFrame();
  await hide(jonas, board, frame);

  const result = await change(mira, board, { op: 'set', object: note, props: { parent: null } });

  expect(result).toMatchObject({ overruled: [{ object: note, cause: 'deleted' }] });
  expect((await contentsFor(mira, board)).has(note)).toBe(false);
  const [part] = await withheldFor(jonas, board);
  expect(part?.objects.find(({ id }) => id === note)?.props.parent).toBe(frame);
});

it('WRK-13 AK6: with a connector from outside should attach it again, also after a restart', async () => {
  const { board, frame, note } = await boardWithFrame();
  const connector = randomUUID();
  const free = { object: null, anchor: null, x: 2_000, y: 160 };
  const place = { x: 0, y: 0, order: 'V00002' } as const;
  const props = {
    ...kinds.connector.defaults(),
    ...place,
    start: free,
    end: { ...free, object: note, x: 180, y: 160 },
  };
  await change(aylin, board, { op: 'create', object: connector, kind: 'connector', props });
  const endFor = async () => (await contentsFor(mira, board)).get(connector)?.props;
  const before = await endFor();
  await hide(jonas, board, frame);
  const during = await endFor();
  const later = await startServer({ databaseUrl: first.databaseUrl });

  const { status } = await show(await later.signIn('jonas'), board, frame);

  await later.close();
  waitUntilShown();
  expect(status).toBe(204);
  expect(during).toMatchObject({ end: { object: null, x: area.width } });
  expect(await endFor()).toEqual(before);
});

it('WRK-13 AK5: with the contents shown should bring back everything at one moment', async () => {
  const { board, frame, note, other } = await boardWithFrame();
  const before = await contentsFor(mira, board);
  await hide(jonas, board, frame);
  const observers = [await join(mira, board), await join(emil, board)];

  const { status } = await show(jonas, board, frame);

  const entries = await Promise.all(
    observers.map(async (observer) => {
      const message = await observer.next('entries');
      return message.entries[0];
    }),
  );
  expect(status).toBe(204);
  expect(entries[0]).toEqual(entries[1]);
  expect(entries[0]?.shownAt).toBeDefined();
  expect(
    entries[0]?.operations.flatMap((each) => (each.op === 'create' ? each.object.id : [])),
  ).toEqual([note, other].toSorted());
  expect(await contentsFor(mira, board)).toEqual(before);
  expect(await withheldFor(jonas, board)).toEqual([]);
});

it('WRK-13 AK5: with full access should show what somebody else has hidden', async () => {
  const { board, frame } = await boardWithFrame();
  await hide(jonas, board, frame);

  const [other, owner] = [await show(mira, board, frame), await show(aylin, board, frame)];

  expect([other.status, owner.status]).toEqual([403, 204]);
});

it('with a frame hidden twice should change nothing the second time', async () => {
  const { board, frame } = await boardWithFrame();
  await hide(jonas, board, frame);
  const { seq } = await documentFor(mira, board);

  const { status } = await hide(aylin, board, frame);

  expect(status).toBe(204);
  expect((await documentFor(mira, board)).seq).toBe(seq);
  expect(await withheldFor(jonas, board)).toHaveLength(1);
});

it('WRK-13 AK2: with a vote about a hidden note should leave it out of the ranking', async () => {
  const { board, frame, note } = await boardWithFrame();
  const votes = `/api/boards/${board}/votes`;
  const { body } = await startVote(board, null);
  const { id } = body as { id: Id };
  await mira.request('PUT', `${votes}/${id}/choices/${note}`, { body: { votes: 1 } });
  await jonas.request('POST', `${votes}/${id}/close`);
  const observer = await join(emil, board);

  await hide(jonas, board, frame);

  const { state } = await observer.next(
    'workshop',
    (message) => message.state.vote?.result?.ranking.length === 0,
  );
  const { vote } = await mira.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  // More people than votes would show that some are missing.
  expect(state.vote?.result?.voters).toBe(0);
  expect(vote?.result).toEqual({ ranking: [], voters: 0 });
});

async function openVoteWith(
  board: Id,
  ...choices: readonly (readonly [Client, Id])[]
): Promise<Id> {
  const { id } = (await startVote(board, null)).body as { id: Id };
  for (const [client, object] of choices) {
    const path = `/api/boards/${board}/votes/${id}/choices/${object}`;
    const { status } = await client.request('PUT', path, { body: { votes: 1 } });
    if (status !== 200) throw new Error('The vote was not counted');
  }
  return id;
}

function ownVotes(client: Client, board: Id, vote: Id) {
  return client.get(`/api/boards/${board}/votes/${vote}/own`, ownVotesSchema);
}

async function closeVote(board: Id, vote: Id): Promise<unknown> {
  await jonas.request('POST', `/api/boards/${board}/votes/${vote}/close`);
  const { vote: closed } = await mira.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  return closed?.result;
}

it('WRK-07 AK7: with a voted note hidden should give the votes back as if it was deleted', async () => {
  const boards = [await boardWithFrame(), await boardWithFrame()] as const;
  const votes = await Promise.all(
    boards.map(({ board, note }) => openVoteWith(board, [mira, note])),
  );
  const [hidden, deleted] = boards;
  await hide(jonas, hidden.board, hidden.frame);
  await change(aylin, deleted.board, { op: 'delete', object: deleted.note });

  const own = await Promise.all(
    boards.map(({ board }, index) => ownVotes(mira, board, votes[index] ?? '')),
  );

  expect(own.map(({ choices, left }) => ({ choices, left }))).toEqual([
    { choices: [], left: 1 },
    { choices: [], left: 1 },
  ]);
});

it('WRK-07 AK7: with a voted note shown again before the end should count its votes', async () => {
  const { board, frame, note } = await boardWithFrame();
  const vote = await openVoteWith(board, [mira, note]);
  await hide(jonas, board, frame);
  await show(jonas, board, frame);
  waitUntilShown();

  const result = await closeVote(board, vote);

  expect(result).toEqual({ ranking: [{ object: note, votes: 1 }], voters: 1 });
});

it('WRK-13 AK2: with a vote ended while notes are hidden should never tell about their votes', async () => {
  const { board, frame, note } = await boardWithFrame();
  const open = randomUUID();
  await change(aylin, board, newNote(open, { x: 2_000 }));
  const vote = await openVoteWith(board, [mira, open], [aylin, note]);
  await hide(jonas, board, frame);

  const during = await closeVote(board, vote);

  await show(jonas, board, frame);
  waitUntilShown();
  const { vote: later } = await mira.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  expect(during).toEqual({ ranking: [{ object: open, votes: 1 }], voters: 1 });
  expect(later?.result).toEqual(during);
});

/** A hidden frame with a table that has lost a row with the secret before. */
async function boardWithRemovedRow() {
  const { board, frame } = await boardWithFrame();
  const [table, row, column] = [randomUUID(), randomUUID(), randomUUID()];
  const [cell, height] = [`cell/${row}/${column}`, { rank: 'V00000', height: 48 }];
  const props = {
    ...{ ...kinds.table.defaults(), x: 10, y: 300, order: 'V00001', parent: frame },
    ...{ [`columns/${column}`]: { rank: 'V00000', width: 160 }, [`rows/${row}`]: height },
  };
  await change(aylin, board, { op: 'create', object: table, kind: 'table', props }, {
    ...newText(table, 'Zwirbelkranz im Moos'),
    field: cell,
  } as Operation);
  await change(aylin, board, { op: 'set', object: table, props: { [`rows/${row}`]: null } });
  await hide(jonas, board, frame);
  const returnRow: Operation = { op: 'set', object: table, props: { [`rows/${row}`]: height } };
  return { board, frame, table, cell, returnRow };
}

it('WRK-13 AK2: with a table hidden should keep the texts of its removed rows from everybody', async () => {
  const { board, table, returnRow } = await boardWithRemovedRow();

  const result = await change(mira, board, returnRow);

  const kept = await first.database
    .selectFrom('removed_text')
    .select('field')
    .where('board_id', '=', board)
    .execute();
  expect(result).toMatchObject({
    status: 'accepted',
    overruled: [{ object: table, cause: 'deleted' }],
  });
  expect(JSON.stringify(opened.map(({ messages }) => messages).slice(-1))).not.toContain('Zwirbel');
  expect(kept).toEqual([]);
});

it('with a table shown again should still bring back the texts of its removed rows', async () => {
  const { board, frame, table, cell, returnRow } = await boardWithRemovedRow();
  await show(jonas, board, frame);
  waitUntilShown();

  await change(mira, board, returnRow);

  const { objects } = await documentFor(mira, board);
  const { content } = objects.find(({ id }) => id === table)?.texts[cell] ?? {};
  expect(JSON.stringify(content)).toContain('Zwirbelkranz im Moos');
});

it.each(['frame', 'lanes'] as const)(
  'WRK-13 AK2: with something deleted from hidden %s should let nobody bring it back',
  async (kind) => {
    const { board, frame } = await boardWithFrame();
    const [holder, deleted] = [randomUUID(), randomUUID()];
    const place = { x: 20, y: 320, order: 'V00001', parent: frame };
    const props = { ...kinds[kind].defaults(), ...place, isVeiled: undefined };
    const { isVeiled: _, ...writable } = props;
    await change(
      aylin,
      board,
      { op: 'create', object: holder, kind, props: writable } as Operation,
      newNote(deleted, { x: 30, y: 330, parent: holder }),
    );
    await change(aylin, board, { op: 'delete', object: deleted });
    await hide(jonas, board, frame);

    const restored = await change(mira, board, { op: 'restore', object: deleted });

    const replaced = await change(mira, board, newNote(deleted));
    expect(restored).toMatchObject({ overruled: [{ object: deleted, cause: 'deleted' }] });
    expect(replaced).toMatchObject({ status: 'rejected', reason: 'id_taken' });
    expect((await documentFor(mira, board)).objects.map(({ id }) => id)).not.toContain(deleted);
  },
);

it('WRK-13 AK2: with a frame hidden should no longer keep its contents in the saved board', async () => {
  const { board, frame, note } = await boardWithFrame();

  await hide(jonas, board, frame);

  const { objects } = await first.database
    .selectFrom('board_snapshot')
    .select('objects')
    .where('board_id', '=', board)
    .executeTakeFirstOrThrow();
  expect(objects.map(({ id }) => id)).toEqual([frame]);
  expect(JSON.stringify(objects)).not.toContain(note);
});

it('WRK-13 AK2: with a picture only in a hidden frame should not deliver it to others', async () => {
  const { board, frame } = await boardWithFrame();
  const picture = await addPicture(board);
  await change(aylin, board, newImage(picture, frame));
  const statusFor = (client: Client) => statusOfPicture(client, board, picture);
  const before = await statusFor(mira);

  await hide(jonas, board, frame);

  // Each instance has files of its own in the tests, and this one has the picture.
  const moderator = await first.signIn('jonas');
  const during = await Promise.all([moderator, aylin, mira, emil].map(statusFor));
  await show(jonas, board, frame);
  expect(before).toBe(200);
  expect(during).toEqual([200, 200, 404, 404]);
  expect(await statusFor(mira)).toBe(200);
});

it('WRK-13 AK2: with the id of a hidden picture should not get it by adding it again', async () => {
  const { board, frame } = await boardWithFrame();
  const picture = await addPicture(board);
  await change(aylin, board, newImage(picture, frame));
  await hide(jonas, board, frame);

  const result = await change(mira, board, newImage(picture, null));

  expect(result).toMatchObject({ status: 'rejected', reason: 'invalid' });
  expect(await statusOfPicture(mira, board, picture)).toBe(404);
});

it('with a picture shown elsewhere as well should still deliver it', async () => {
  const { board, frame } = await boardWithFrame();
  const picture = await addPicture(board);
  await change(aylin, board, newImage(picture, frame), newImage(picture, null));

  await hide(jonas, board, frame);

  expect(await statusOfPicture(await first.signIn('emil'), board, picture)).toBe(200);
});

it('WRK-13 AK2: with a hidden picture that comes back with a deleted object should not take it into copies and templates', async () => {
  const { board, frame } = await boardWithFrame();
  const picture = await addPicture(board);
  const deleted = randomUUID();
  await change(aylin, board, newImage(picture, frame), {
    ...newImage(picture, null),
    object: deleted,
  });
  await change(aylin, board, { op: 'delete', object: deleted });
  await hide(aylin, board, frame);
  const back = await change(aylin, board, { op: 'restore', object: deleted });
  const headers = () => ({ 'idempotency-key': randomUUID() });

  const copy = await aylin.request('POST', `/api/boards/${board}/copies`, {
    headers: headers(),
    body: { name: 'Copy', withVoteResults: false },
  });
  const template = await aylin.request('POST', '/api/own-templates', {
    headers: headers(),
    body: { board, frame: null, name: 'Template', audience: { type: 'personal' } },
  });

  const idOf = ({ body }: Answer) => (body as { id: Id }).id;
  const [inCopy, inTemplate] = await Promise.all([
    first.database.selectFrom('media').select('id').where('board_id', '=', idOf(copy)).execute(),
    first.database
      .selectFrom('template_media')
      .select('id')
      .where('template_id', '=', idOf(template))
      .execute(),
  ]);
  expect([back?.status, copy.status, template.status]).toEqual(['accepted', 201, 201]);
  expect([inCopy, inTemplate]).toEqual([[], []]);
});

it('WRK-13 AK2: with the right to moderate withdrawn should no longer give out the contents', async () => {
  const { board, frame } = await boardWithFrame();
  await hide(jonas, board, frame);
  const before = await withheldFor(jonas, board);

  await aylin.share(board, accountOf('jonas'), 'comment');

  const { status } = await show(jonas, board, frame);
  expect(before).toHaveLength(1);
  expect(await withheldFor(jonas, board)).toEqual([]);
  expect(status).toBe(403);
});

it('with contents hidden should name the authors only to whoever may see them', async () => {
  const { board, frame } = await boardWithFrame();
  await change(mira, board, newNote(randomUUID(), { parent: frame }));
  await hide(jonas, board, frame);

  const [hider, viewer] = await Promise.all([jonas, emil].map((client) => listFor(client, board)));

  expect(hider?.people.map(({ id }) => id).toSorted()).toEqual(
    [accountOf('aylin'), accountOf('mira')].toSorted(),
  );
  expect(viewer?.people).toEqual([]);
});

it('WRK-13 AK2: with a frame hidden should tell only people who may moderate to look again', async () => {
  const { board, frame } = await boardWithFrame();
  const [moderator, viewer] = [await join(aylin, board), await join(emil, board)];

  await hide(jonas, board, frame);

  const { area } = await moderator.next('changed');
  // Whatever comes later proves that the notice would have arrived by now.
  const later = randomUUID();
  await change(aylin, board, newNote(later));
  await viewer.next('entries', (message) => JSON.stringify(message).includes(later));
  expect(area).toBe('withheld');
  expect(viewer.of('changed')).toEqual([]);
});

/** Jonas has hidden a frame, and then Mira the one around it. */
async function boardWithNestedFrames() {
  const { board, frame: inner, note } = await boardWithFrame();
  const outer = randomUUID();
  await change(aylin, board, newFrame(outer), {
    op: 'set',
    object: inner,
    props: { parent: outer },
  });
  await hide(jonas, board, inner);
  await hide(mira, board, outer);
  return { board, inner, outer, note };
}

it('with the frame around it hidden as well should wait with the inner contents', async () => {
  const { board, inner, outer } = await boardWithNestedFrames();

  const answer = await show(jonas, board, inner);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'contents_hidden']);
  expect(await withheldFor(jonas, board)).toEqual([]);
  expect((await withheldFor(mira, board)).map(({ id }) => id)).toEqual([outer]);
  expect((await withheldFor(aylin, board)).map(({ id }) => id)).toEqual([outer, inner]);
});

it('with the frame around it shown should leave the inner contents hidden', async () => {
  const { board, inner, outer, note } = await boardWithNestedFrames();

  await show(mira, board, outer);

  const { objects } = await documentFor(mira, board);
  expect(objects.find(({ id }) => id === inner)?.props).toMatchObject({ isVeiled: true });
  expect(objects.map(({ id }) => id)).not.toContain(note);
  expect((await withheldFor(jonas, board)).map(({ id }) => id)).toEqual([inner]);
  waitUntilShown();
  expect((await show(jonas, board, inner)).status).toBe(204);
});

it('with a hidden frame inside should refuse to hide the frame around it as an object', async () => {
  const { board, frame } = await boardWithFrame();
  const outer = randomUUID();
  await change(aylin, board, newFrame(outer), {
    op: 'set',
    object: frame,
    props: { parent: outer },
  });
  await hide(jonas, board, frame);

  const answer = await jonas.request('POST', `/api/boards/${board}/objects/${outer}/hide`);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'contents_hidden']);
});

it('with a round running should refuse to hide a frame', async () => {
  const { board, frame } = await boardWithFrame();
  await startRound(board, frame);

  const answer = await hide(jonas, board, frame);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'round_running']);
  expect(await withheldFor(jonas, board)).toEqual([]);
});

it('with a vote about the frame should refuse to hide it', async () => {
  const { board, frame } = await boardWithFrame();
  await startVote(board, frame);

  const answer = await hide(jonas, board, frame);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'vote_running']);
});

it.each([
  ['a round', startRound],
  ['a vote', startVote],
])('with a hidden frame should refuse to start %s in it', async (_case, start) => {
  const { board, frame } = await boardWithFrame();
  await hide(jonas, board, frame);

  const answer = await start(board, frame);

  expect([answer.status, codeOf(answer)]).toEqual([409, 'contents_hidden']);
});

it.each([
  ['somebody who may only view', () => emil, 403],
  ['somebody who may edit', () => mira, 204],
])('WRK-13 AK1: with %s should answer by who may moderate', async (_case, who, status) => {
  const { board, frame } = await boardWithFrame();

  const answer = await hide(who(), board, frame);

  expect(answer.status).toBe(status);
});

function protect(board: Id, object: Id): Promise<TransactionResult | undefined> {
  return change(aylin, board, { op: 'set', object, props: { protected: true } });
}

it.each(['frame', 'note'] as const)(
  'WRK-13 AK1, ZFL-09 AK2: with the %s protected should let only full access hide the frame',
  async (which) => {
    const prepared = await boardWithFrame();
    const { board, frame } = prepared;
    await protect(board, prepared[which]);

    const refused = await hide(jonas, board, frame);
    const seen = (await documentFor(mira, board)).objects.length;
    const { status } = await hide(aylin, board, frame);

    expect([refused.status, codeOf(refused), seen]).toEqual([403, 'forbidden', 3]);
    expect(status).toBe(204);
  },
);

it.each(['frame', 'note'] as const)(
  'WRK-13 AK1, ZFL-09 AK2: with the %s protected and full access withdrawn should no longer show the contents',
  async (which) => {
    const prepared = await boardWithFrame();
    const { board, frame } = prepared;
    await protect(board, prepared[which]);
    await aylin.share(board, accountOf('jonas'), 'full');
    await hide(jonas, board, frame);
    await aylin.share(board, accountOf('jonas'), 'edit');

    const answer = await show(jonas, board, frame);

    expect([answer.status, codeOf(answer)]).toEqual([403, 'forbidden']);
    expect((await documentFor(mira, board)).objects.map(({ id }) => id)).toEqual([frame]);
  },
);

it('ZUS-11 AK2: with a protected note should let only full access hide and show it', async () => {
  const { board, note } = await boardWithFrame();
  await protect(board, note);
  const path = `/api/boards/${board}/objects/${note}`;

  const refused = await jonas.request('POST', `${path}/hide`);
  const answers = [
    await aylin.request('POST', `${path}/hide`),
    await aylin.request('POST', `${path}/show`),
  ];

  expect([refused.status, codeOf(refused)]).toEqual([403, 'forbidden']);
  expect(answers.map(({ status }) => status)).toEqual([204, 204]);
});

it('with something that is no frame should refuse to hide it', async () => {
  const { board, note } = await boardWithFrame();

  const { status } = await hide(jonas, board, note);

  expect(status).toBe(404);
});

it.each([
  ['GET', '/withheld'],
  ['POST', `/frames/${randomUUID()}/hide`],
  ['POST', `/frames/${randomUUID()}/show`],
])(
  'ZUG-10 AK2: with no access should answer %s %s as if there was no board',
  async (method, path) => {
    const board = await aylin.createBoard();

    const { status } = await emil.request(method, `/api/boards/${board}${path}`);

    expect(status).toBe(404);
  },
);
