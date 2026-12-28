import { randomUUID } from 'node:crypto';
import { kinds, type Id, type Operation } from '@zukumi/model';
import { workshopStateSchema } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';
import { HiddenNotes } from '../src/rounds/hidden-notes.ts';
import { transaction } from './support/changes.ts';
import { hiddenNote, save, startRound, wholeView } from './support/rounds.ts';
import {
  announcementMs,
  untilRevealMs,
  goneForMs,
  patience,
  wholeBoard,
  pointer,
  anonymous,
  first,
  aylin,
  jonas,
  advance,
  join,
  sharedBoard,
  runningRound,
  read,
  revealed,
  submit,
  setUp,
  reset,
  tearDown,
} from './support/round-boards.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

it('WRK-04 AK1: with a round started should announce it five seconds ahead', async () => {
  const board = await sharedBoard();
  const askedAt = Date.now();

  const round = await startRound(aylin, board, { durationMs: 60_000 });

  const startsAt = Date.parse(round.startsAt);
  expect(round).toMatchObject({ area: wholeView.area, names: 'shown', others: 'sheets' });
  expect(startsAt - askedAt).toBeGreaterThanOrEqual(announcementMs - 50);
  expect(Date.parse(round.endsAt ?? '') - startsAt).toBe(60_000);
});

it('WRK-04 AK1, WRK-05 AK1: with a round started should tell everybody its area, time and names', async () => {
  const board = await sharedBoard();

  const started = await startRound(aylin, board, { ...anonymous, durationMs: 60_000 });

  const { round } = await jonas.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  expect(round).toEqual(started);
  expect(round).toMatchObject({ area: wholeView.area, durationMs: 60_000, names: 'anonymous' });
});

it('WRK-05 AK1: with an anonymous round running should not start over with names', async () => {
  const { board } = await runningRound(anonymous);

  const { status } = await aylin.request('POST', `/api/boards/${board}/rounds`, {
    body: wholeView,
  });

  const { round } = await jonas.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  expect(status).toBe(409);
  expect(round).toMatchObject({ names: 'anonymous', others: 'count' });
});

it('with a round already running should refuse another one', async () => {
  const { board } = await runningRound();

  const { status, body } = await aylin.request('POST', `/api/boards/${board}/rounds`, {
    body: wholeView,
  });

  expect(status).toBe(409);
  expect(body).toMatchObject({ code: 'round_running' });
});

it('WRK-01 AK4: with somebody else moderating should not let others start or end a round', async () => {
  const { board, round } = await runningRound();

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);

  expect(status).toBe(403);
});

it('WRK-01 AK3: with the moderator gone should keep the round going until somebody else reveals', async () => {
  const { board, round, reader, writer } = await runningRound();
  await save(writer, hiddenNote(round));
  reader.socket.terminate();
  await reader.closed;
  advance(goneForMs);
  const { round: before } = await jonas.get(`/api/boards/${board}/workshop`, workshopStateSchema);

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);

  advance(untilRevealMs);
  await revealed(writer);
  expect(before).toMatchObject({ id: round, shownAt: null });
  expect(status).toBe(200);
  expect((await read(board, jonas)).objects).toMatchObject([{ kind: 'note' }]);
});

it('WRK-05 AK1: with an anonymous round should show only the count and one look for all', async () => {
  const board = await sharedBoard();

  const round = await startRound(aylin, board, { names: 'anonymous', others: 'sheets' });

  expect(round).toMatchObject({
    others: 'count',
    look: { format: 'normal', scale: 1, color: 'straw' },
  });
});

it('WRK-04 AK10: with somebody who may only comment should tell their number before the start', async () => {
  const board = await sharedBoard('comment');
  await Promise.all([join(aylin, board), join(jonas, board)]);
  const path = `/api/boards/${board}/rounds/preview`;

  const preview = await vi.waitUntil(async () => {
    const { body } = await aylin.request('POST', path, { body: wholeView });
    return z.object({ present: z.number() }).parse(body).present === 2 ? body : null;
  }, patience);

  expect(preview).toEqual({ present: 2, cannotWrite: 1, frames: 0 });
});

it('WRK-04 AK9: with people done should show everybody the numbers without names', async () => {
  const { board, round, reader, writer } = await runningRound({ others: 'count' });
  await save(writer, hiddenNote(round));

  await jonas.request('PUT', `/api/boards/${board}/rounds/${round}/done`);
  advance(5_000);

  const message = await reader.next('round_progress', ({ done }) => done === 1);
  expect(message).toEqual({
    type: 'round_progress',
    round,
    notes: [{ frame: null, count: 1 }],
    done: 1,
    total: 2,
  });
});

it('WRK-04 AK9: with somebody going on writing should take them back out of the number', async () => {
  const { board, round, reader } = await runningRound();
  const path = `/api/boards/${board}/rounds/${round}/done`;
  await jonas.request('PUT', path);
  advance(5_000);
  await reader.next('round_progress', ({ done }) => done === 1);

  await jonas.request('DELETE', path);

  advance(5_000);
  const last = await reader.until('a report without anybody done', () => {
    const report = reader.of('round_progress').at(-1);
    return report?.done === 0 ? report : undefined;
  });
  expect(last).toMatchObject({ done: 0, total: 2 });
});

it.each(['comment', 'view'])(
  'WRK-04 AK10: with somebody whose right is only to %s should not count them among the writers',
  async (right) => {
    const board = await sharedBoard(right);
    const [reader] = await Promise.all([join(aylin, board), join(jonas, board)]);
    await startRound(aylin, board);

    advance(announcementMs);

    expect(await reader.next('round_progress')).toMatchObject({ done: 0, total: 1 });
  },
);

it('WRK-04 AK4: with notes in several frames should tell their number in each and outside', async () => {
  const board = await sharedBoard();
  const [reader, writer] = [await join(aylin, board), await join(jonas, board)];
  const [left, right] = [randomUUID(), randomUUID()];
  const frameAt = (object: Id, x: number, order: string): Operation => ({
    op: 'create',
    object,
    kind: 'frame',
    props: { ...kinds.frame.defaults(), x, y: 0, width: 800, height: 600, order },
  });
  await submit(reader, [frameAt(left, 0, 'V00001'), frameAt(right, 3_000, 'V00002')]);
  const { id: round } = await startRound(aylin, board, { area: wholeBoard, others: 'count' });
  advance(announcementMs);

  for (const x of [100, 400, 3_100, 9_000]) {
    await save(writer, hiddenNote(round, { place: { x, y: 100 } }));
  }

  advance(5_000);
  const { notes } = await reader.next('round_progress', (report) =>
    report.notes.some(({ frame }) => frame === null),
  );
  expect(new Map(notes.map(({ frame, count }) => [frame, count]))).toEqual(
    new Map([
      [left, 2],
      [right, 1],
      [null, 1],
    ]),
  );
});

it('WRK-04 AK5: with somebody moving during the round should not tell anybody', async () => {
  const { board, reader, writer } = await runningRound();
  // Both instances know by now that the round has begun.
  await Promise.all([reader.next('round_progress'), writer.next('round_progress')]);
  writer.send({
    type: 'presence',
    presence: { pointer, selection: [], writing: randomUUID(), moving: null },
  });

  const late = await join(jonas, board);

  // Whoever has come later proves that the movement would have arrived.
  const { connection } = await late.next('welcome');
  await reader.next('presence', ({ joined }) =>
    joined.some((person) => person.connection === connection),
  );
  const everything = JSON.stringify([reader, late].map(({ messages }) => messages));
  expect(everything).not.toContain(String(pointer.x));
});

it('WRK-06 AK2: with the countdown stopped should go on without an end', async () => {
  const { board, round } = await runningRound({ durationMs: 10_000 });
  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);

  const { status, body } = await aylin.request(
    'POST',
    `/api/boards/${board}/rounds/${round}/continue`,
  );

  expect(status).toBe(200);
  expect(body).toMatchObject({ round: { endsAt: null, remainingMs: null, shownAt: null } });
});

it('WRK-04 AK10: with nobody on the board should count nobody before the start', async () => {
  const board = await sharedBoard('view');

  const { body } = await aylin.request('POST', `/api/boards/${board}/rounds/preview`, {
    body: wholeView,
  });

  expect(body).toEqual({ present: 0, cannotWrite: 0, frames: 0 });
});

it('with a frame that is gone as the area should not start a round', async () => {
  const board = await sharedBoard();

  const { status } = await aylin.request('POST', `/api/boards/${board}/rounds`, {
    body: { ...wholeView, area: { type: 'frame', frame: randomUUID() } },
  });

  expect(status).toBe(400);
});

it.each([
  ['POST', 'reveal'],
  ['POST', 'continue'],
  ['POST', 'off'],
  ['PUT', 'done'],
  ['DELETE', 'done'],
])('with %s %s for another round should leave the running one alone', async (method, action) => {
  const { board, round } = await runningRound();
  const path = `/api/boards/${board}/rounds/${randomUUID()}/${action}`;

  const { status } = await aylin.request(method, path);

  const { body } = await aylin.request('GET', `/api/boards/${board}/workshop`);
  expect(status).toBe(409);
  expect(body).toMatchObject({ round: { id: round, endsAt: null, shownAt: null } });
});

it('WRK-06 AK2: with the countdown over should not let anybody go on writing', async () => {
  const { board, round } = await runningRound();
  await aylin.request('POST', `/api/boards/${board}/rounds/${round}/reveal`);
  // The countdown is over, but the last versions may still arrive.
  advance(5_500);

  const { status } = await aylin.request('POST', `/api/boards/${board}/rounds/${round}/continue`);

  expect(status).toBe(409);
});

it('with nothing changed should not repeat the numbers of the round', async () => {
  const { reader } = await runningRound({ others: 'count' });
  await reader.next('round_progress');
  const counting = vi.spyOn(first.app.get(HiddenNotes), 'progressOf');
  onTestFinished(() => {
    counting.mockRestore();
  });

  advance(5_000);

  await vi.waitUntil(() => counting.mock.settledResults[0]?.type === 'fulfilled', patience);
  const last = transaction();
  reader.send({ type: 'transactions', transactions: [last] });
  // Messages keep their order, so another number would have come before this answer.
  await reader.next('results', ({ results }) => results[0]?.transaction === last.id);
  expect(reader.of('round_progress')).toHaveLength(1);
});

it('with a board nobody can see should not tell whether it has a round', async () => {
  const board = await aylin.createBoard();

  const { status } = await jonas.request('POST', `/api/boards/${board}/rounds`, {
    body: wholeView,
  });

  expect(status).toBe(404);
});
