import { randomUUID } from 'node:crypto';
import { kinds, type Id, type Operation } from '@zukumi/model';
import { type RoundSettings, workshopStateSchema } from '@zukumi/model/service';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { newNote, newText, textOf, transaction } from './support/changes.ts';
import { hiddenNote, save, startRound, wholeView } from './support/rounds.ts';
import {
  announcementMs,
  wholeBoard,
  aylin,
  jonas,
  advance,
  join,
  sharedBoard,
  runningRound,
  read,
  reveal,
  revealed,
  submit,
  setUp,
  reset,
  tearDown,
} from './support/round-boards.ts';

beforeAll(setUp);

afterEach(reset);

afterAll(tearDown);

it('WRK-04 AK1: with a frame as the area should lock it and place notes in it', async () => {
  const board = await sharedBoard();
  const frame = randomUUID();
  const reader = await join(aylin, board);
  const writer = await join(jonas, board);
  const props = { ...kinds.frame.defaults(), x: 3_000, y: 0, order: 'V00000' };
  const create = { op: 'create', object: frame, kind: 'frame', props } as const;
  reader.send({
    type: 'transactions',
    transactions: [transaction(create, newText(frame, 'Ideas'))],
  });
  await reader.next('results');
  const { id: round } = await startRound(aylin, board, { area: { type: 'frame', frame } });
  advance(announcementMs);
  await save(writer, hiddenNote(round));

  reader.send({
    type: 'transactions',
    transactions: [transaction({ op: 'delete', object: frame })],
  });

  const { results } = await reader.next('results', (message) =>
    message.results.some(({ status }) => status === 'rejected'),
  );
  const sheets = (await read(board)).objects.filter(({ kind }) => kind === 'hidden_sheet');
  expect(results).toMatchObject([{ reason: 'locked_by_round' }]);
  expect(sheets).toMatchObject([{ props: { parent: frame } }]);
  expect(sheets[0]?.props.x).toBeGreaterThanOrEqual(3_000);
});

it('WRK-04 AK11: with a full frame that is as high as it can be should leave a board everybody can open', async () => {
  const board = await sharedBoard();
  const [reader, writer] = [await join(aylin, board), await join(jonas, board)];
  const [frame, cover] = [randomUUID(), randomUUID()];
  const place = { x: 0, y: 0, order: 'V00000', width: 1_000, height: 100_000 };
  await submit(reader, [
    { op: 'create', object: frame, kind: 'frame', props: { ...kinds.frame.defaults(), ...place } },
    { op: 'create', object: cover, kind: 'shape', props: { ...kinds.shape.defaults(), ...place } },
  ]);
  const { id: round } = await startRound(aylin, board, { area: { type: 'frame', frame } });
  advance(announcementMs);

  const { status } = await save(writer, hiddenNote(round));
  const during = await read(board);
  const workshop = await aylin.get(`/api/boards/${board}/workshop`, workshopStateSchema);
  await reveal(board, round);
  await revealed(reader);

  const after = await read(board);
  expect(status).toBe('saved');
  expect([during, after].map(({ objects }) => objects.length)).toEqual([3, 3]);
  expect(after.objects.find(({ id }) => id === frame)?.props).toMatchObject({ height: 100_000 });
  expect(workshop.round?.area).toMatchObject({ rect: { height: 100_000 } });
});

it('WRK-04 AK1, AK8: with the whole board as the area should hide new notes and leave everything else open', async () => {
  const board = await sharedBoard();
  const [reader, writer] = [await join(aylin, board), await join(jonas, board)];
  const open = randomUUID();
  const empty = randomUUID();
  await submit(reader, [newNote(open), newText(open, 'Before'), newNote(empty)]);
  const { id: round, area } = await startRound(aylin, board, { area: wholeBoard });
  advance(announcementMs);
  const far = { x: 40_000, y: -9_000 };
  const shape = { ...kinds.shape.defaults(), x: 0, y: 600, order: 'V00000' };
  const written = (await read(board)).objects.find(({ id }) => id === open);

  const { status, place } = await save(writer, hiddenNote(round, { place: far }));
  await submit(writer, [
    newText(open, 'Changed', textOf(written)),
    { op: 'create', object: randomUUID(), kind: 'shape', props: shape },
  ]);
  const refused = [transaction(newNote(randomUUID())), transaction(newText(empty, 'Too open'))];
  writer.send({ type: 'transactions', transactions: refused });

  const { results } = await writer.next('results', (message) =>
    message.results.some((result) => result.transaction === refused.at(-1)?.id),
  );
  expect(area).toEqual({ type: 'board' });
  expect([status, place]).toEqual(['saved', null]);
  expect(results).toMatchObject([
    { status: 'rejected', reason: 'locked_by_round' },
    { status: 'rejected', reason: 'locked_by_round' },
  ]);
  const props: unknown = expect.objectContaining(far);
  expect((await read(board)).objects).toEqual(
    expect.arrayContaining([expect.objectContaining({ kind: 'hidden_sheet', props })]),
  );
});

it.each<[RoundSettings['others'], object]>([
  ['sheets', { x: 40_000, y: 0 }],
  // Beside what lay there before the round. Its own place could tell who has written it.
  ['count', { x: 520, y: 120 }],
])(
  'WRK-05 AK3, WRK-06 AK6: with the whole board and others seeing %s should reveal the note at %j',
  async (others, place) => {
    const board = await sharedBoard();
    const [reader, writer] = [await join(aylin, board), await join(jonas, board)];
    await submit(reader, [newNote(randomUUID(), { x: 100, y: 100 })]);
    const { id: round } = await startRound(aylin, board, { area: wholeBoard, others });
    advance(announcementMs);
    const note = hiddenNote(round, { place: { x: 40_000, y: 0 } });
    await save(writer, note);

    await reveal(board, round);

    await revealed(reader);
    const { objects } = await read(board);
    expect(objects.find(({ id }) => id === note.id)).toMatchObject({ kind: 'note', props: place });
  },
);

it('WRK-05 AK4: with the whole board as the area should count all of its frames before the start', async () => {
  const board = await sharedBoard();
  const reader = await join(aylin, board);
  const frameAt = (x: number): Operation => ({
    op: 'create',
    object: randomUUID(),
    kind: 'frame',
    props: { ...kinds.frame.defaults(), x, y: 0, order: 'V00000' },
  });
  await submit(reader, [frameAt(0), frameAt(90_000)]);

  const { body } = await aylin.request('POST', `/api/boards/${board}/rounds/preview`, {
    body: { ...wholeView, area: wholeBoard },
  });

  expect(body).toMatchObject({ frames: 2 });
});

it.each<[string, (chosen: Id) => RoundSettings['area'], number]>([
  ['the visible part', () => wholeView.area, 1],
  ['one frame', (frame) => ({ type: 'frame', frame }), 1],
  ['the whole board', () => wholeBoard, 5],
])(
  'WRK-05 AK4: with %s as the area should count only frames that begin in it',
  async (...[, areaOf, frames]) => {
    const board = await sharedBoard();
    const reader = await join(aylin, board);
    const inside = randomUUID();
    const frameAt = (object: Id, x: number, y: number): Operation => ({
      op: 'create',
      object,
      kind: 'frame',
      props: { ...kinds.frame.defaults(), x, y, order: 'V00000' },
    });
    await submit(reader, [
      frameAt(inside, 100, 100),
      frameAt(randomUUID(), -9_000, 100),
      frameAt(randomUUID(), 100, -9_000),
      frameAt(randomUUID(), 9_000, 100),
      frameAt(randomUUID(), 100, 9_000),
      newNote(randomUUID(), { x: 200, y: 200 }),
    ]);

    const { body } = await aylin.request('POST', `/api/boards/${board}/rounds/preview`, {
      body: { ...wholeView, area: areaOf(inside) },
    });

    expect(body).toMatchObject({ frames });
  },
);

it('WRK-04 AK11: with no room left should let the area grow downwards and tell everybody', async () => {
  const rect = { x: 0, y: 0, width: 300, height: 300 };
  const { round, reader, writer } = await runningRound({ area: { type: 'view', rect } });
  await save(writer, hiddenNote(round, { place: { x: 20, y: 20 } }));

  const { status, place } = await save(writer, hiddenNote(round, { place: { x: 20, y: 20 } }));

  const { state } = await reader.next(
    'workshop',
    (message) =>
      message.state.round?.area.type === 'view' && message.state.round.area.rect.height > 300,
  );
  expect(status).toBe('saved');
  expect(place?.y).toBeGreaterThanOrEqual(300);
  expect(state.round?.area).toMatchObject({ rect: { x: 0, y: 0, width: 300 } });
});
