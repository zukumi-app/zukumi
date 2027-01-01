import { randomUUID } from 'node:crypto';
import {
  kinds,
  orderBetween,
  without,
  type Id,
  type Operation,
  type SentOperation,
  type Stand,
} from '@zukumi/model';
import { vi } from 'vitest';
import { newNote, newText } from '../../test/support/changes.ts';
import { LiveConnection } from '../../test/support/live.ts';
import { accountOf } from '../../test/support/server.ts';
import { endEverything, readEverything } from './everything.ts';
import type { Observer } from './observer.ts';
import { Scene } from './scene.ts';
import type { Heard } from './traces.ts';

export const secret = 'Quorvex blimsaat trundelpfiff';
/** Owns the board and hides the frame, so nothing is secret for this person. */
const entitled = 'mira';
export const patience = { timeout: 10_000, interval: 20 };
export const settledMs = 300;
export const instances = 2;
export let scene: Scene;
export let owner: LiveConnection;

/** Without names, everybody reads along. */
export async function open(only?: Parameters<typeof Scene.create>[0]): Promise<void> {
  scene = await Scene.create(only);
  owner = await LiveConnection.join(scene.owner, scene.board);
  // Otherwise the news of the owner could arrive in the middle of what a test compares.
  await heardEverywhere(
    ({ channel, text }) => channel === 'presence' && text.includes(accountOf(entitled)),
  );
}

/** Waits until everybody has got a message of this kind, usually from each of the two instances. */
export async function heardEverywhere(
  isWanted: (heard: Heard) => boolean,
  times = instances,
): Promise<void> {
  await vi.waitUntil(() => others().every((each) => countIn(each, isWanted) >= times), patience);
}

function countIn({ heard }: Observer, isWanted: (heard: Heard) => boolean): number {
  return heard.filter(isWanted).length;
}

export async function leave(): Promise<void> {
  owner.socket.terminate();
  await scene.close();
}

export interface PreparedFrame {
  readonly frame: Id;
  readonly notes: readonly Id[];
  /** Right before the frame was hidden. */
  readonly stand: Stand;
}

export function newFrame(object: Id, order: string): Operation {
  const defaults = without(kinds.frame.defaults(), 'isVeiled');
  const place = { x: 0, y: 2_000, width: 2_000, height: 1_000, order };
  return { op: 'create', object, kind: 'frame', props: { ...defaults, ...place } };
}

export async function save(...operations: SentOperation[]): Promise<void> {
  const change = { id: randomUUID(), operations };
  owner.send({ type: 'transactions', transactions: [change] });
  const { results } = await owner.next('results', (message) =>
    message.results.some((result) => result.transaction === change.id),
  );
  if (results[0]?.status !== 'accepted') throw new Error('The change was not saved');
}

export async function ask(path: string): Promise<number> {
  const { status } = await scene.owner.request('POST', `/api/boards/${scene.board}/${path}`);
  return status;
}

/**
 * Keys of their own, as browsers send them. Otherwise the server would have to move others. What is
 * created later on top still shows by its key how many came before it, which is a known limit.
 */
export function layersBetween(lowest: string, above: string, count: number): string[] {
  const layers: string[] = [];
  for (let below = lowest; layers.length < count;) {
    below = orderBetween(below, above);
    layers.push(below);
  }
  return layers;
}

/** A frame with notes and a connector from outside. */
export async function prepareFrame(numberOfNotes: number): Promise<PreparedFrame> {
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

export function others(): Observer[] {
  return scene.observers.filter(({ name }) => name !== entitled);
}

/**
 * Hides the frame and waits until everybody has seen the contents disappear. Whoever had the board
 * open has read them before, so only what the returned function gives counts.
 */
export async function hide({ frame }: PreparedFrame): Promise<() => Heard[]> {
  // Comes together with the contents disappearing, also if none of them were left on the board.
  const isVeil = ({ channel, text }: Heard): boolean =>
    channel === 'entries' && text.includes(frame) && text.includes('"isVeiled":true');
  // The frame may have been hidden before.
  const before = new Map(others().map((each) => [each, countIn(each, isVeil)]));
  if ((await ask(`frames/${frame}/hide`)) !== 204) throw new Error('The frame was not hidden');
  await vi.waitUntil(
    () => others().every((each) => countIn(each, isVeil) >= (before.get(each) ?? 0) + instances),
    patience,
  );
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
export async function heardAfterHiding(prepared: PreparedFrame): Promise<Heard[]> {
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
