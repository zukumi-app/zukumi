import { randomUUID } from 'node:crypto';
import { emptyTextField, kinds, type Id } from '@zukumi/model';
import { boardDatesSchema } from '@zukumi/model/service';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const dayMs = 86_400_000;
/** Days the clock of the server is ahead. */
let ahead = 0;
let server: TestServer;

beforeAll(async () => {
  server = await startServer();
});

afterAll(async () => {
  await server.close();
});

const dayAhead = (days: number) => new Date(Date.now() + days * dayMs).toISOString().slice(0, 10);

function letDayPass(): void {
  server.advanceTime(dayMs);
  ahead += 1;
}

async function addFrame(board: Id): Promise<void> {
  const id = randomUUID();
  const props = { ...kinds.frame.defaults(), x: 0, y: 0, order: 'V00000' };
  const object = { id, kind: 'frame', props, texts: { text: emptyTextField(id) } } as const;
  await server.app
    .get(Documents)
    .change(board, () => Promise.resolve({ operations: [{ op: 'put', object }], result: null }));
}

/** Sessions do not last until the next day. */
async function datesOf(board: Id) {
  const aylin = await server.signIn('aylin');
  return aylin.get(`/api/boards/${board}/dates`, boardDatesSchema);
}

it('BRD-08 AK2: with a new board should name the day it was created and no change', async () => {
  const aylin = await server.signIn('aylin');
  const board = await aylin.createBoard();

  const dates = await datesOf(board);

  expect(dates).toEqual({ createdOn: dayAhead(0), changedOn: null });
});

it('BRD-08 AK2: with a change on another day should name that day', async () => {
  const aylin = await server.signIn('aylin');
  const board = await aylin.createBoard();
  await addFrame(board);
  letDayPass();
  await addFrame(board);
  const changedOn = dayAhead(ahead);
  letDayPass();

  const dates = await datesOf(board);

  expect(dates).toEqual({ createdOn: dayAhead(0), changedOn });
});

it('BRD-08 AK2: with all entries deleted after their time should still name the day of the last change', async () => {
  const aylin = await server.signIn('aylin');
  const board = await aylin.createBoard();
  await addFrame(board);
  const changedOn = dayAhead(ahead);
  await server.app.get(Documents).renewSnapshot(board);
  await server.database.deleteFrom('board_entry').where('board_id', '=', board).execute();
  letDayPass();

  const dates = await datesOf(board);

  expect(dates.changedOn).toBe(changedOn);
});

it('BRD-08 AK2: with a change that is still held back should not tell of it', async () => {
  const aylin = await server.signIn('aylin');
  const board = await aylin.createBoard();
  await addFrame(board);
  await server.database
    .updateTable('board_entry')
    .set({ shown_at: new Date(Date.now() + (ahead + 1) * dayMs) })
    .where('board_id', '=', board)
    .execute();

  const dates = await datesOf(board);

  expect(dates.changedOn).toBeNull();
});

it('BRD-08 AK2: with a guest should refuse the days, although the guest sees the board', async () => {
  const [aylin, lotte] = await Promise.all([server.signIn('aylin'), server.signIn('lotte')]);
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('lotte'), 'edit');

  const { status } = await lotte.request('GET', `/api/boards/${board}/dates`);

  expect(status).toBe(403);
});
