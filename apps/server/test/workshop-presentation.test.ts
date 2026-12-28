import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import { presenterNoteSchema } from '@zukumi/model/service';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { newNote } from './support/changes.ts';
import { accountOf } from './support/server.ts';
import {
  server,
  aylin,
  jonas,
  emil,
  openBoard,
  send,
  stateFor,
  codeOf,
  change,
  createFrame,
  setUp,
  tearDown,
} from './support/workshop.ts';

beforeAll(setUp);

afterAll(tearDown);

it('WRK-11 AK1: with a frame shown should name the person who presents', async () => {
  const board = await openBoard();
  const frame = randomUUID();

  await send(jonas, board, 'PATCH', { presentation: { frame } });

  const { presentation } = await stateFor(emil, board);
  expect(presentation).toMatchObject({ frame, presenter: { id: accountOf('jonas') } });
});

it.each([
  ['turn the page', { frame: randomUUID() }],
  ['end it', null],
])('WRK-11 AK5: with somebody presenting should let nobody else %s', async (...[, wanted]) => {
  const board = await openBoard();
  const frame = randomUUID();
  await send(jonas, board, 'PATCH', { presentation: { frame } });

  const answer = await send(aylin, board, 'PATCH', { presentation: wanted });

  const { presentation } = await stateFor(emil, board);
  expect([answer.status, codeOf(answer)]).toEqual([409, 'somebody_presents']);
  expect(presentation).toMatchObject({ frame, presenter: { id: accountOf('jonas') } });
});

it('WRK-11 AK5: with the presentation taken over should let only the new person go on', async () => {
  const board = await openBoard();
  const frame = randomUUID();
  await send(jonas, board, 'PATCH', { presentation: { frame } });

  const taken = await send(aylin, board, 'PATCH', { presentation: { frame, takesOver: true } });

  const former = await send(jonas, board, 'PATCH', { presentation: { frame: randomUUID() } });
  const { presentation } = await stateFor(emil, board);
  expect([taken.status, former.status]).toEqual([200, 409]);
  expect(presentation).toMatchObject({ frame, presenter: { id: accountOf('aylin') } });
});

it('WRK-11 AK5: with somebody presenting should let them turn the page and end it', async () => {
  const board = await openBoard();
  const next = randomUUID();
  await send(jonas, board, 'PATCH', { presentation: { frame: randomUUID() } });

  await send(jonas, board, 'PATCH', { presentation: { frame: next } });

  const { presentation } = await stateFor(emil, board);
  const { status } = await send(jonas, board, 'PATCH', { presentation: null });
  expect(presentation?.frame).toBe(next);
  expect(status).toBe(200);
  expect((await stateFor(emil, board)).presentation).toBeNull();
});

it('WRK-11 AK2: with notes for presenting should give them to nobody else', async () => {
  const board = await openBoard();
  const path = `/api/boards/${board}/workshop/presenter-notes/${await createFrame(board)}`;
  await jonas.request('PUT', path, { body: { text: 'Pause\nhere' } });

  const [own, ofOwner, ofViewer] = await Promise.all(
    [jonas, aylin, emil].map((client) => client.get(path, presenterNoteSchema)),
  );

  expect(own).toEqual({ text: 'Pause\nhere' });
  expect([ofOwner, ofViewer]).toEqual([{ text: '' }, { text: '' }]);
});

it.each([
  ['an id that nothing has', () => Promise.resolve(randomUUID())],
  [
    'a note',
    async (board: Id) => {
      const note = randomUUID();
      await change(board, newNote(note));
      return note;
    },
  ],
])('WRK-11 AK2: with %s in place of a frame should store no notes', async (...[, prepare]) => {
  const board = await openBoard();
  const path = `/api/boards/${board}/workshop/presenter-notes/${await prepare(board)}`;

  const { status } = await jonas.request('PUT', path, { body: { text: 'Pause' } });

  const rows = await server.database
    .selectFrom('presenter_note')
    .select('text')
    .where('board_id', '=', board)
    .execute();
  expect(status).toBe(404);
  expect(rows).toEqual([]);
});

it('WRK-11 AK2: with the frame gone should still let people empty their note', async () => {
  const board = await openBoard();
  const frame = await createFrame(board);
  const path = `/api/boards/${board}/workshop/presenter-notes/${frame}`;
  await jonas.request('PUT', path, { body: { text: 'Draft' } });
  await change(board, { op: 'delete', object: frame });

  const { status } = await jonas.request('PUT', path, { body: { text: '' } });

  const note = await jonas.get(path, presenterNoteSchema);
  expect(status).toBe(204);
  expect(note.text).toBe('');
});

it('WRK-11 AK2: with an emptied note should store nothing', async () => {
  const board = await openBoard();
  const path = `/api/boards/${board}/workshop/presenter-notes/${await createFrame(board)}`;
  await jonas.request('PUT', path, { body: { text: 'Draft' } });

  await jonas.request('PUT', path, { body: { text: '' } });

  const rows = await server.database
    .selectFrom('presenter_note')
    .select('text')
    .where('board_id', '=', board)
    .execute();
  expect(rows).toEqual([]);
});
