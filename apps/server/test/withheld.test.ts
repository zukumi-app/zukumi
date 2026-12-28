import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  kinds,
  PROTOCOL_VERSION,
  type Id,
  type Operation,
} from '@zukumi/model';
import { boardPreviewSchema } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { newNote, newText } from './support/changes.ts';
import { LiveConnection, type MessageOf } from './support/live.ts';
import { accountOf, startServer } from './support/server.ts';
import {
  area,
  secret,
  first,
  aylin,
  jonas,
  mira,
  emil,
  opened,
  join,
  change,
  boardWithFrame,
  hide,
  show,
  documentFor,
  listFor,
  withheldFor,
  waitUntilShown,
  codeOf,
  contentsFor,
  boardWithNestedFrames,
  setUp,
  prepare,
  reset,
  tearDown,
} from './support/withheld.ts';

beforeAll(setUp);

beforeEach(prepare);

afterEach(reset);

afterAll(tearDown);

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

function takesAway({ entries }: MessageOf<'entries'>, ids: readonly Id[]): boolean {
  const deleted = entries.flatMap(({ operations }) =>
    operations.flatMap((operation) => (operation.op === 'delete' ? operation.object : [])),
  );
  return ids.every((id) => deleted.includes(id));
}

it('WRK-13 AK3: with the board open should take the contents away within two seconds', async () => {
  const { board, frame, note, other } = await boardWithFrame();
  const observers = [await join(mira, board), await join(emil, board)];
  const startedAt = performance.now();

  await hide(jonas, board, frame);

  await Promise.all(
    observers.map((observer) =>
      observer.next('entries', (message) => takesAway(message, [note, other])),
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
])('WRK-13 AK4: with a hidden frame should let nobody %s', async (...[, operationOn]) => {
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
