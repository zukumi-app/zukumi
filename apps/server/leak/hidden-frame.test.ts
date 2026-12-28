import { randomUUID } from 'node:crypto';
import {
  kinds,
  orderBetween,
  transactionSchema,
  without,
  type Id,
  type Operation,
  type Stand,
  type SentOperation,
} from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newNote, newText, transaction } from '../test/support/changes.ts';
import { LiveConnection } from '../test/support/live.ts';
import { accountOf } from '../test/support/server.ts';
import { endEverything, readEverything } from './support/everything.ts';
import type { Observer } from './support/observer.ts';
import { Scene } from './support/scene.ts';
import { shapesOf } from './support/shapes.ts';
import { tracesOf, type Heard } from './support/traces.ts';

const secret = 'Quorvex blimsaat trundelpfiff';
/** Owns the board and hides the frame, so nothing is secret for this person. */
const entitled = 'mira';
const patience = { timeout: 10_000, interval: 20 };
const settledMs = 300;
const instances = 2;
let scene: Scene;
let owner: LiveConnection;

/** Without names, everybody reads along. */
async function open(only?: Parameters<typeof Scene.create>[0]): Promise<void> {
  scene = await Scene.create(only);
  owner = await LiveConnection.join(scene.owner, scene.board);
  // Otherwise the news of the owner could arrive in the middle of what a test compares.
  await heardEverywhere(
    ({ channel, text }) => channel === 'presence' && text.includes(accountOf(entitled)),
  );
}

/** Waits until everybody has got a message of this kind from each of the two instances. */
async function heardEverywhere(isWanted: (heard: Heard) => boolean): Promise<void> {
  await vi.waitUntil(
    () => others().every(({ heard }) => heard.filter(isWanted).length >= instances),
    patience,
  );
}

async function leave(): Promise<void> {
  owner.socket.terminate();
  await scene.close();
}

beforeEach(async () => {
  await open();
});

afterEach(leave);

interface PreparedFrame {
  readonly frame: Id;
  readonly notes: readonly Id[];
  /** Right before the frame was hidden. */
  readonly stand: Stand;
}

function newFrame(object: Id, order: string): Operation {
  const defaults = without(kinds.frame.defaults(), 'isVeiled');
  const place = { x: 0, y: 2_000, width: 2_000, height: 1_000, order };
  return { op: 'create', object, kind: 'frame', props: { ...defaults, ...place } };
}

async function save(...operations: SentOperation[]): Promise<void> {
  const change = { id: randomUUID(), operations };
  owner.send({ type: 'transactions', transactions: [change] });
  const { results } = await owner.next('results', (message) =>
    message.results.some((result) => result.transaction === change.id),
  );
  if (results[0]?.status !== 'accepted') throw new Error('The change was not saved');
}

async function ask(path: string): Promise<number> {
  const { status } = await scene.owner.request('POST', `/api/boards/${scene.board}/${path}`);
  return status;
}

/**
 * Keys of their own, as browsers send them. Otherwise the server would have to move others. What is
 * created later on top still shows by its key how many came before it, which is a known limit.
 */
function layersBetween(lowest: string, above: string, count: number): string[] {
  const layers: string[] = [];
  for (let below = lowest; layers.length < count;) {
    below = orderBetween(below, above);
    layers.push(below);
  }
  return layers;
}

/** A frame with notes and a connector from outside. */
async function prepareFrame(numberOfNotes: number): Promise<PreparedFrame> {
  const frame = randomUUID();
  const notes = Array.from({ length: numberOfNotes }, () => randomUUID());
  const [frameOrder, connectorOrder] = [scene.nextOrder(), scene.nextOrder()];
  const layers = layersBetween(frameOrder, connectorOrder, numberOfNotes);
  await save(
    newFrame(frame, frameOrder),
    ...notes.flatMap((note, index) => [
      newNote(note, { x: 100 + index, y: 2_100, parent: frame, order: layers[index] ?? '' }),
      newText(note, secret),
    ]),
    {
      op: 'create',
      object: randomUUID(),
      kind: 'connector',
      props: {
        ...kinds.connector.defaults(),
        x: 0,
        y: 0,
        order: connectorOrder,
        start: { object: scene.openNote, anchor: null, x: 0, y: 0 },
        end: { object: notes[0] ?? null, anchor: null, x: 0, y: 0 },
      },
    },
  );
  return { frame, notes, stand: await scene.stand() };
}

function others(): Observer[] {
  return scene.observers.filter(({ name }) => name !== entitled);
}

/**
 * Hides the frame and waits until everybody has seen the contents disappear. Whoever had the board
 * open has read them before, so only what the returned function gives counts.
 */
async function hide({ frame, notes: [note = ''] }: PreparedFrame): Promise<() => Heard[]> {
  if ((await ask(`frames/${frame}/hide`)) !== 204) throw new Error('The frame was not hidden');
  const hasGone = ({ channel, text }: Heard): boolean =>
    channel === 'entries' && text.includes(`{"op":"delete","object":"${note}"}`);
  await heardEverywhere(hasGone);
  const known = new Map(others().map(({ name, heard }) => [name, heard.length]));
  const between = (): Heard[] => scene.heard.filter(({ channel }) => /^(bus|log)/.test(channel));
  const knownBetween = between().length;
  return () => [
    ...others().flatMap(({ name, heard }) =>
      heard
        .slice(known.get(name))
        .map((each) => ({ ...each, channel: `${name}: ${each.channel}` })),
    ),
    ...between().slice(knownBetween),
  ];
}

/** Everybody asks for everything, also as a new browser and as one that has just been away. */
async function heardAfterHiding(prepared: PreparedFrame): Promise<Heard[]> {
  const heard = await hide(prepared);
  for (const stand of [prepared.stand, { ...prepared.stand, seq: 0 }]) {
    await Promise.all(others().map((observer) => observer.connect(stand)));
    for (const observer of others()) observer.closeOthers();
  }
  await readEverything(scene, others());
  await endEverything(scene, others());
  // Comes over the connections, so it may arrive after the answer to signing out.
  await heardEverywhere(({ channel }) => channel === 'bye');
  return heard();
}

it('WRK-13 AK2: with a frame hidden should give nobody its contents on any way', async () => {
  const prepared = await prepareFrame(3);

  const heard = await heardAfterHiding(prepared);

  expect(heard.length).toBeGreaterThan(0);
  expect([secret, ...prepared.notes].flatMap((each) => tracesOf(each, heard))).toEqual([]);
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

  const bringBack = transaction({ op: 'set', object: table, props: { [`rows/${row}`]: height } });
  await Promise.all(
    others().map(async (observer) => {
      const socket = await observer.connect(await scene.stand());
      socket.send(JSON.stringify({ type: 'transactions', transactions: [bringBack] }));
    }),
  );
  await new Promise((resolve) => {
    setTimeout(resolve, settledMs);
  });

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
