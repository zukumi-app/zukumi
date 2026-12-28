import { randomUUID } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { emptyTextField, idSchema, type Id, type Presence, type Transaction } from '@zukumi/model';
import { openTextDoc, textFragment } from '@zukumi/model/text';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import type { WebSocket } from 'ws';
import * as Y from 'yjs';
import { z } from 'zod';
import { connect, type Database } from '../src/database/database.ts';
import { newNote, transaction } from '../test/support/changes.ts';
import { LiveConnection } from '../test/support/live.ts';
import { clientOf, createFilledBoard, createPeople } from './prepare.ts';
import { limitOf, type Busy } from './limit.ts';
import { describeLoad, readMemoryPeaks, readProcessorTimes, shareOf } from './machine.ts';
import { percentile, report, save, times } from './report.ts';

const people = 100;
const writers = 30;
const writeEveryMs = 300;
const moveEveryMs = 50;
const warmUpMs = 5_000;
const measuredMs = 30_000;
/** Reading every message of everyone would keep this process busier than the servers. */
const observersPerInstance = 5;
const askEveryMs = 250;
/** Only what is measured, because checking everything would delay this process. */
const pointerSchema = z.object({ pointer: z.object({ x: z.number() }).nullable() });
const heardSchema = z.object({
  entries: z.array(z.object({ transaction: idSchema })).optional(),
  changed: z.array(z.object({ connection: idSchema, presence: pointerSchema })).optional(),
});

let database: Database;

beforeAll(() => {
  database = connect(inject('measuredDatabase'));
});

afterAll(async () => {
  await database.destroy();
});

interface Participant {
  readonly instance: number;
  readonly own: Id;
  readonly socket: WebSocket;
}

interface Sent {
  readonly at: number;
  readonly instance: number;
}

/** What the observers have heard, in milliseconds since it was sent. */
interface Heard {
  isMeasuring: boolean;
  readonly sent: Map<Id, Sent>;
  readonly ownInstance: number[];
  readonly otherInstance: number[];
  readonly pointers: number[];
}

function listen({ socket, own, instance }: Participant, heard: Heard): void {
  socket.on('message', (data: Buffer) => {
    const now = performance.now();
    if (!heard.isMeasuring) return;
    const message = heardSchema.parse(JSON.parse(data.toString()));
    for (const entry of message.entries ?? []) {
      const origin = heard.sent.get(entry.transaction);
      if (origin === undefined) continue;
      const list = origin.instance === instance ? heard.ownInstance : heard.otherInstance;
      list.push(now - origin.at);
    }
    for (const { connection, presence } of message.changed ?? []) {
      // The pointers carry the time they were sent at.
      if (connection !== own && presence.pointer !== null)
        heard.pointers.push(now - presence.pointer.x);
    }
  });
}

/** A few participants of each instance measure for all of them. */
function observe(participants: readonly Participant[], heard: Heard): void {
  for (const instance of [0, 1]) {
    const observers = participants
      .filter((participant) => participant.instance === instance)
      .slice(0, observersPerInstance);
    for (const observer of observers) listen(observer, heard);
  }
}

type Metrics = readonly Map<string, number>[];

/** What the machine and the servers have done while everybody was busy. */
interface Load {
  readonly processor: readonly [before: ProcessorTimes, after: ProcessorTimes];
  readonly databaseAnswers: number[];
  readonly instanceAnswers: number[];
  readonly memory: Awaited<ReturnType<typeof readMemoryPeaks>>;
  readonly observerDelay: number;
}
type ProcessorTimes = Awaited<ReturnType<typeof readProcessorTimes>>;

async function measureLoad(heard: Heard): Promise<Load> {
  const askingDatabase = startAsking(async () => sql`select 1`.execute(database));
  const askingInstance = startAsking(async () =>
    fetch(`${inject('instances')[0] ?? ''}/health/live`),
  );
  const delay = monitorEventLoopDelay({ resolution: 10 });
  delay.enable();
  const processorBefore = await readProcessorTimes();
  heard.isMeasuring = true;
  await pause(measuredMs);
  heard.isMeasuring = false;
  const processorAfter = await readProcessorTimes();
  delay.disable();
  const [databaseAnswers, instanceAnswers] = [askingDatabase(), askingInstance()];
  return {
    ...{ processor: [processorBefore, processorAfter], databaseAnswers, instanceAnswers },
    memory: await readMemoryPeaks(),
    // The timer behind it fires every ten milliseconds, which is no delay.
    observerDelay: Math.max(0, delay.percentile(95) / 1e6 - 10),
  };
}

/** Everybody moves and some write, until the load is measured. */
async function keepBusy(participants: readonly Participant[], heard: Heard): Promise<Load> {
  const timers = [
    ...participants.map((participant, index) => startMoving(participant, index)),
    ...participants
      .slice(0, writers)
      .map((participant, index) => startWriting(participant, index, heard.sent)),
  ];
  await pause(warmUpMs);
  const load = await measureLoad(heard);
  timers.forEach((stop) => {
    stop();
  });
  await pause(1_000);
  return load;
}

/** What the instances have counted between two moments. */
class Counted {
  readonly before: Metrics;
  readonly after: Metrics;

  constructor(before: Metrics, after: Metrics) {
    this.before = before;
    this.after = after;
  }

  total(name: string): number {
    return this.after.reduce(
      (sum, metrics, index) =>
        sum + (metrics.get(name) ?? 0) - (this.before[index]?.get(name) ?? 0),
      0,
    );
  }

  mean(name: string): number {
    const [sum, count] = [`zukumi_${name}_seconds_sum`, `zukumi_${name}_seconds_count`];
    return (this.total(sum) / this.total(count)) * 1000;
  }
}

/** Percent of one core, by service. */
function sharesIn({ processor: [before, after] }: Load, what: 'usedMs' | 'throttledMs'): number[] {
  return (['first', 'second', 'postgres', 'valkey'] as const).map((service) =>
    shareOf(before[service], after[service], what),
  );
}

function busyDuring(load: Load, counted: Counted): Busy {
  const [first = 0, second = 0, postgres = 0] = sharesIn(load, 'usedMs');
  const [firstHeld = 0, secondHeld = 0] = sharesIn(load, 'throttledMs');
  return {
    instanceCpu: Math.max(first, second),
    instanceThrottled: Math.max(firstHeld, secondHeld),
    databaseCpu: postgres,
    lockWait: counted.mean('lock_wait'),
    lockHeld: counted.mean('lock_held'),
    saving: counted.mean('saving'),
    distribution: counted.mean('distribution'),
    network: Math.min(...load.databaseAnswers),
    observerDelay: load.observerDelay,
  };
}

function machineLines(load: Load): Record<string, string> {
  const { memory } = load;
  const [first = 0, second = 0, postgres = 0, valkey = 0] = sharesIn(load, 'usedMs');
  const [firstHeld = 0, secondHeld = 0] = sharesIn(load, 'throttledMs');
  return {
    'one core used by instances, percent': `${first.toFixed(0)} and ${second.toFixed(0)}`,
    'instances held back, percent of the time': `${firstHeld.toFixed(1)} and ${secondHeld.toFixed(1)}`,
    'one core used by database and bus, percent': `${postgres.toFixed(0)} and ${valkey.toFixed(0)}`,
    'most memory of the instances, MB': `${memory.first.toFixed(0)} and ${memory.second.toFixed(0)}`,
    'most memory of database and bus, MB': `${memory.postgres.toFixed(0)} and ${memory.valkey.toFixed(0)}`,
  };
}

function reportRound(title: string, heard: Heard, load: Load, counted: Counted): void {
  const busy = busyDuring(load, counted);
  report(title, {
    'transactions sent': String(heard.sent.size),
    'write batches': String(counted.total('zukumi_lock_held_seconds_count')),
    'lock held, mean ms': counted.mean('lock_held'),
    'lock held, p95 below ms': upperBound(counted, 'lock_held', 0.95),
    'lock wait, mean ms': counted.mean('lock_wait'),
    'saving, mean ms': counted.mean('saving'),
    ...times('change visible, same instance', heard.ownInstance),
    ...times('change visible, other instance (Q-10)', heard.otherInstance),
    ...times('pointer visible (Q-11)', heard.pointers),
    'connections lost': String(counted.total('zukumi_connections_closed_total{reason="lost"}')),
    ...machineLines(load),
    'distribution, mean ms': busy.distribution,
    ...times('answer of the database', load.databaseAnswers),
    ...times('answer of an instance', load.instanceAnswers),
    'delay of this program, p95 ms': busy.observerDelay,
    'most likely limit': limitOf(busy),
    'load of the machine': describeLoad(),
  });
}

it.each([
  { notes: 500, requirement: 'Q-10', limit: 150 },
  { notes: 5_000, requirement: 'Q-14', limit: 150 },
  { notes: 10_000, requirement: 'Q-16', limit: 300 },
])('V-C: full round on a board with $notes notes', async ({ notes, requirement, limit }) => {
  const board = await createFilledBoard(database, notes);
  const accounts = await createPeople(database, board, people);
  const participants = await Promise.all(
    accounts.map(({ cookie }, index) => join(board, cookie, index % 2)),
  );
  const before = await Promise.all(inject('instances').map(readMetrics));
  const heard: Heard = {
    ...{ isMeasuring: false, sent: new Map() },
    ...{ ownInstance: [], otherInstance: [], pointers: [] },
  };
  observe(participants, heard);

  const load = await keepBusy(participants, heard);
  const counted = new Counted(before, await Promise.all(inject('instances').map(readMetrics)));
  for (const { socket } of participants) socket.terminate();

  const title = `Full round, ${String(notes)} notes, ${String(people)} people, ${String(writers)} writing`;
  reportRound(title, heard, load, counted);
  const busy = busyDuring(load, counted);
  const visible = percentile(heard.otherInstance, 0.95);
  const subject = `${String(notes)} notes, 100 people`;
  save(
    { requirement, subject, key: 'change visible', unit: 'ms', value: visible, limit },
    {
      ...{ requirement: 'Q-11', subject, key: 'pointer visible', unit: 'ms' },
      ...{ value: percentile(heard.pointers, 0.95), limit: 150 },
    },
    { cause: limitOf(busy), requirement, subject, isMet: visible <= limit, busy },
  );
  expect(visible).toBeLessThanOrEqual(limit);
  expect(percentile(heard.pointers, 0.95)).toBeLessThanOrEqual(150);
});

async function join(board: Id, cookie: string, instance: number): Promise<Participant> {
  const url = inject('instances')[instance] ?? '';
  const connection = await LiveConnection.join(clientOf(url, cookie), board);
  const { connection: own } = await connection.next('welcome');
  const { socket } = connection;
  // From here on the measurement reads the messages itself.
  socket.removeAllListeners('message');
  return { instance, own, socket };
}

function startMoving({ socket }: Participant, index: number): () => void {
  return startRepeating(moveEveryMs, index / people, () => {
    const presence: Presence = {
      pointer: { x: performance.now(), y: index },
      selection: [],
      writing: null,
      moving: null,
    };
    send(socket, { type: 'presence', presence });
  });
}

/** Writes a few characters at a time into an own note, as somebody who types. */
function startWriting(
  { socket, instance }: Participant,
  index: number,
  sent: Map<Id, Sent>,
): () => void {
  const note = randomUUID();
  const doc = openTextDoc(emptyTextField(note));
  const text = new Y.XmlText();
  const updates: Uint8Array[] = [];
  doc.on('update', (update: Uint8Array) => {
    updates.push(update);
  });
  const paragraph = textFragment(doc).get(0);
  if (!(paragraph instanceof Y.XmlElement)) throw new Error('A new text has one paragraph');
  paragraph.insert(0, [text]);
  const submit = (change: Transaction): void => {
    sent.set(change.id, { at: performance.now(), instance });
    send(socket, { type: 'transactions', transactions: [change] });
  };
  submit(transaction(newNote(note)));
  return startRepeating(writeEveryMs, index / writers, () => {
    text.insert(text.length, 'abc');
    const update = Buffer.from(Y.mergeUpdates(updates.splice(0))).toString('base64');
    submit(transaction({ op: 'text', object: note, field: 'text', generation: note, update }));
  });
}

/** Spreads the participants over the interval, because people do not act in step. */
function startRepeating(everyMs: number, offset: number, act: () => void): () => void {
  let interval: NodeJS.Timeout | undefined;
  const start = setTimeout(() => {
    interval = setInterval(act, everyMs);
  }, everyMs * offset);
  return () => {
    clearTimeout(start);
    clearInterval(interval);
  };
}

/** Asks again and again. The returned function ends it and returns how long the answers took. */
function startAsking(ask: () => Promise<unknown>): () => number[] {
  const answers: number[] = [];
  const timer = setInterval(() => {
    const from = performance.now();
    ask().then(
      () => answers.push(performance.now() - from),
      () => answers.push(Infinity),
    );
  }, askEveryMs);
  return () => {
    clearInterval(timer);
    return answers;
  };
}

function send(socket: WebSocket, message: unknown): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

async function readMetrics(url: string): Promise<Map<string, number>> {
  const text = await (await fetch(`${url}/health/metrics`)).text();
  const lines = text.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
  return new Map(
    lines.map((line) => {
      const end = line.lastIndexOf(' ');
      return [line.slice(0, end), Number(line.slice(end + 1))];
    }),
  );
}

/** Upper end of the bucket that contains the given share of all values. */
function upperBound({ before, after }: Counted, name: string, share: number): number {
  const prefix = `zukumi_${name}_seconds_bucket{le="`;
  const counts = new Map<number, number>();
  after.forEach((metrics, index) => {
    for (const [key, value] of metrics) {
      if (!key.startsWith(prefix)) continue;
      const bound = Number(key.slice(prefix.length, -2).replace('+Inf', 'Infinity'));
      const added = value - (before[index]?.get(key) ?? 0);
      counts.set(bound, (counts.get(bound) ?? 0) + added);
    }
  });
  const all = counts.get(Infinity) ?? 0;
  const bound = [...counts].find(([, count]) => count >= all * share)?.[0] ?? Infinity;
  return bound * 1000;
}

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}
