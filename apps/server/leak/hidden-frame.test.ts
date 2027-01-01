import { randomUUID } from 'node:crypto';
import {
  boardDocumentSchema,
  kinds,
  transactionResultSchema,
  transactionSchema,
  type Id,
  type Operation,
  type TransactionResult,
} from '@zukumi/model';
import { workshopStateSchema } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { newNote, newText, transaction } from '../test/support/changes.ts';
import {
  ask,
  heardAfterHiding,
  heardEverywhere,
  hide,
  instances,
  leave,
  open,
  others,
  owner,
  patience,
  prepareFrame,
  save,
  scene,
  secret,
  settledMs,
} from './support/hidden-frames.ts';
import type { Observer } from './support/observer.ts';
import { shapesOf } from './support/shapes.ts';
import { tracesOf, type Heard } from './support/traces.ts';

beforeEach(async () => {
  await open();
});

afterEach(leave);

/** Only a vote has a question as well. */
async function prepareStep(frame: Id, brief: string, question: string): Promise<void> {
  const path = `/api/boards/${scene.board}/workshop`;
  const { version } = await scene.owner.get(path, workshopStateSchema);
  const settings = { question, perPerson: 3, perObject: 1, guestsMayVote: false };
  const step = { id: randomUUID(), brief, frame, durationMs: null, tools: null };
  const { status } = await scene.owner.request('PUT', `${path}/agenda`, {
    body: { steps: [{ ...step, activity: { type: 'vote', settings } }] },
    headers: { 'if-match': `"${String(version)}"` },
  });
  if (status !== 200) throw new Error('The agenda was not saved');
}

it('WRK-13 AK2: with a frame hidden should give nobody its contents on any way', async () => {
  const prepared = await prepareFrame(3);

  const heard = await heardAfterHiding(prepared);

  expect(heard.length).toBeGreaterThan(0);
  expect([secret, ...prepared.notes].flatMap((each) => tracesOf(each, heard))).toEqual([]);
});

it('WRK-13 AK2: with a step of the agenda in a hidden frame should tell nobody who may not moderate what it is about', async () => {
  await leave();
  // Whoever may moderate goes on to the step and so tells everybody about it.
  await open(['lotte', 'emil', 'guest']);
  const prepared = await prepareFrame(1);
  const [brief, question] = ['Zwirbelkranz im Moos', 'Knusperflock oder Dingsel?'];
  await prepareStep(prepared.frame, brief, question);
  await heardEverywhere(({ channel, text }) => channel === 'workshop' && text.includes(brief));

  const heard = await heardAfterHiding(prepared);

  expect(heard.some(({ channel }) => channel.endsWith('workshop'))).toBe(true);
  expect([brief, question].flatMap((each) => tracesOf(each, heard))).toEqual([]);
});

it('WRK-13 AK2: with a frame hidden should answer the same to few and to many objects', async () => {
  const shapes: string[][] = [];
  for (const numberOfNotes of [1, 12]) {
    await leave();
    // One reader alone gets everything in the same order.
    await open(['emil']);
    // An open vote reports its progress every few seconds, so by chance one reader would hear it.
    if ((await ask(`votes/${scene.vote}/close`)) >= 300) throw new Error('The vote is still open');
    const heard = await heardAfterHiding(await prepareFrame(numberOfNotes));
    shapes.push(shapesOf(heard.filter(({ channel }) => !/^(bus|log)/.test(channel))));
  }

  expect(shapes[0]?.length).toBeGreaterThan(0);
  expect(shapes[1]).toEqual(shapes[0]);
});

it('WRK-13 AK2: with hidden notes selected should tell nobody which ones or how many', async () => {
  const prepared = await prepareFrame(3);
  const selection = [...prepared.notes];
  const heard = await hide(prepared);
  const heardBefore = new Map(others().map((each) => [each.name, each.heard.length]));

  owner.send({
    type: 'presence',
    presence: {
      pointer: { x: 7, y: 7 },
      selection,
      writing: selection[0] ?? null,
      moving: { objects: selection, dx: 5, dy: 5 },
    },
  });

  await Promise.all(
    others().map((observer) => observer.hears('presence', heardBefore.get(observer.name) ?? 0)),
  );
  await Promise.all(others().map((observer) => observer.connect(prepared.stand)));
  await new Promise((resolve) => {
    setTimeout(resolve, settledMs);
  });
  expect(prepared.notes.flatMap((note) => tracesOf(note, heard()))).toEqual([]);
});

it('WRK-13 AK2: with notes still selected when they are hidden should not name them to newcomers', async () => {
  const prepared = await prepareFrame(3);
  const presence = { pointer: null, selection: [...prepared.notes], writing: null, moving: null };
  owner.send({ type: 'presence', presence });
  const heard = await hide(prepared);

  await Promise.all(others().map((observer) => observer.connect(prepared.stand)));

  await new Promise((resolve) => {
    setTimeout(resolve, settledMs);
  });
  expect(prepared.notes.flatMap((note) => tracesOf(note, heard()))).toEqual([]);
});

it('WRK-13 AK2: with contents just shown should not hide them before everybody has them', async () => {
  const prepared = await prepareFrame(1);
  const heard = await hide(prepared);
  await ask(`frames/${prepared.frame}/show`);

  const status = await ask(`frames/${prepared.frame}/hide`);

  const early = heard().filter(({ channel, text }) => {
    return channel.endsWith('entries') && !text.includes('"shownAt"');
  });
  expect(status).toBe(409);
  // The whole message tells which change it was.
  expect(early.filter(({ text }) => prepared.notes.some((note) => text.includes(note)))).toEqual(
    [],
  );
  expect(prepared.notes.flatMap((note) => tracesOf(note, early))).toEqual([]);
});

it('WRK-13 AK2: with a note deleted before should not tell about it either', async () => {
  const prepared = await prepareFrame(1);
  const deleted = randomUUID();
  await save(
    newNote(deleted, { x: 300, y: 2_300, parent: prepared.frame }),
    newText(deleted, 'Zwirbelkranz im Moos'),
  );
  await save({ op: 'delete', object: deleted });
  const stand = await scene.stand();

  const heard = await heardAfterHiding({ ...prepared, stand });

  expect(tracesOf('Zwirbelkranz im Moos', heard)).toEqual([]);
});

/** Changes the board on a connection of its own and gives the answer to exactly this change. */
async function answerTo(observer: Observer, operation: Operation): Promise<TransactionResult> {
  const change = transaction(operation);
  const socket = await observer.connect(await scene.stand());
  socket.send(JSON.stringify({ type: 'transactions', transactions: [change] }));
  const findAnswer = (): Heard | undefined =>
    observer.heard.find(({ channel, text }) => channel === 'results' && text.includes(change.id));
  const { text } = await vi.waitUntil(findAnswer, patience);
  const { results } = z
    .object({ results: z.array(transactionResultSchema).length(1) })
    .parse(JSON.parse(text));
  const [result] = results;
  if (result === undefined) throw new Error('The answer has no result');
  return result;
}

/** Whoever has got a later change has got everything from before it as well. Gives its object. */
async function hearLaterChange(connections: number): Promise<Id> {
  const later = randomUUID();
  await save(newNote(later, { x: 9_000, y: 0, order: scene.nextOrder() }));
  await heardEverywhere(
    ({ channel, text }) => channel === 'entries' && text.includes(later),
    connections,
  );
  return later;
}

it('WRK-13 AK2: with a removed row of a hidden table brought back should tell nobody its text', async () => {
  const prepared = await prepareFrame(1);
  const [table, row, column] = [randomUUID(), randomUUID(), randomUUID()];
  const height = { rank: 'V00000', height: 48 };
  const props = {
    ...{
      ...kinds.table.defaults(),
      x: 10,
      y: 2_500,
      order: scene.nextOrder(),
      parent: prepared.frame,
    },
    ...{ [`columns/${column}`]: { rank: 'V00000', width: 160 }, [`rows/${row}`]: height },
  };
  const create = { op: 'create', object: table, kind: 'table', props };
  const write = { ...newText(table, 'Zwirbelkranz im Moos'), field: `cell/${row}/${column}` };
  await save(
    ...transactionSchema.parse({ id: randomUUID(), operations: [create, write] }).operations,
  );
  await save({ op: 'set', object: table, props: { [`rows/${row}`]: null } });
  const heard = await hide({ ...prepared, stand: await scene.stand() });

  const bringBack: Operation = { op: 'set', object: table, props: { [`rows/${row}`]: height } };
  const answers = await Promise.all(
    others().map(async (each) => [each.name, await answerTo(each, bringBack)] as const),
  );
  const later = await hearLaterChange(instances + 1);
  const documents = await Promise.all(
    others().map((each) =>
      each.ask('GET /api/boards/:board/document', `/api/boards/${scene.board}/document`),
    ),
  );

  const nothingThere = {
    status: 'accepted',
    overruled: [{ object: table, props: [`rows/${row}`], cause: 'deleted' }],
  };
  expect(Object.fromEntries(answers)).toMatchObject({
    jonas: nothingThere,
    lotte: nothingThere,
    guest: nothingThere,
    emil: { status: 'rejected', reason: 'forbidden' },
  });
  for (const document of documents) {
    const ids = boardDocumentSchema.parse(document).objects.map(({ id }) => id);
    expect(ids).toContain(later);
    expect(ids).not.toContain(table);
  }
  expect(tracesOf('Zwirbelkranz im Moos', heard())).toEqual([]);
});

it('WRK-13 AK2: with a picture known before should not confirm it once it is hidden', async () => {
  const prepared = await prepareFrame(1);
  await save({
    op: 'create',
    object: randomUUID(),
    kind: 'image',
    props: {
      ...kinds.image.defaults(),
      x: 500,
      y: 2_500,
      order: scene.nextOrder(),
      parent: prepared.frame,
      media: scene.picture,
    },
  });
  const path = `/api/boards/${scene.board}/media/${scene.picture}`;
  const [observer] = others();
  if (observer === undefined) throw new Error('Nobody reads along');
  const { headers } = await observer.client.request('HEAD', path);
  await hide({ ...prepared, stand: await scene.stand() });

  const { status } = await observer.client.request('GET', path, {
    headers: { 'if-none-match': headers.get('etag') ?? '' },
  });

  expect(headers.get('etag')).not.toBeNull();
  expect(status).toBe(404);
});
