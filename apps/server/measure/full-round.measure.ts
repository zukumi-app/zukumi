import { randomUUID } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { emptyTextField, type Id, type Presence, type Transaction } from '@zukumi/model';
import { openTextDoc, textFragment } from '@zukumi/model/text';
import { sql } from 'kysely';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import type { WebSocket } from 'ws';
import * as Y from 'yjs';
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
  const changes = { ownInstance: [] as number[], otherInstance: [] as number[] };
  const pointers: number[] = [];
  const sent = new Map<Id, Sent>();
  let isMeasuring = false;

  for (const instance of [0, 1]) {
    const observers = participants
      .filter((participant) => participant.instance === instance)
      .slice(0, observersPerInstance);
    for (const { socket, own } of observers) {
      socket.on('message', (data: Buffer) => {
        const now = performance.now();
        if (!isMeasuring) return;
        const message = JSON.parse(data.toString()) as {
          type: string;
          entries?: { transaction: Id }[];
          changed?: { connection: Id; presence: Presence }[];
        };
        for (const entry of message.entries ?? []) {
          const origin = sent.get(entry.transaction);
          if (origin === undefined) continue;
          const list = origin.instance === instance ? changes.ownInstance : changes.otherInstance;
          list.push(now - origin.at);
        }
        for (const { connection, presence } of message.changed ?? []) {
          // The pointers carry the time they were sent at.
          if (connection !== own && presence.pointer) pointers.push(now - presence.pointer.x);
        }
      });
    }
  }

  const timers = [
    ...participants.map((participant, index) => startMoving(participant, index)),
    ...participants
      .slice(0, writers)
      .map((participant, index) => startWriting(participant, index, sent)),
  ];
  await pause(warmUpMs);
  const askingDatabase = startAsking(async () => sql`select 1`.execute(database));
  const askingInstance = startAsking(async () =>
    fetch(`${inject('instances')[0] ?? ''}/health/live`),
  );
  const delay = monitorEventLoopDelay({ resolution: 10 });
  delay.enable();
  const processorBefore = await readProcessorTimes();
  isMeasuring = true;
  await pause(measuredMs);
  isMeasuring = false;
  const processorAfter = await readProcessorTimes();
  delay.disable();
  const [databaseAnswers, instanceAnswers] = [askingDatabase(), askingInstance()];
  const memory = await readMemoryPeaks();
  timers.forEach((stop) => {
    stop();
  });
  await pause(1_000);
  const after = await Promise.all(inject('instances').map(readMetrics));
  for (const { socket } of participants) socket.terminate();

  const total = (name: string): number =>
    after.reduce((sum, metrics, index) => {
      return sum + (metrics.get(name) ?? 0) - (before[index]?.get(name) ?? 0);
    }, 0);
  const mean = (name: string): number =>
    (total(`zukumi_${name}_seconds_sum`) / total(`zukumi_${name}_seconds_count`)) * 1000;
  const shares = (what: 'usedMs' | 'throttledMs') =>
    (['first', 'second', 'postgres', 'valkey'] as const).map((service) =>
      shareOf(processorBefore[service], processorAfter[service], what),
    );
  const [first = 0, second = 0, postgres = 0, valkey = 0] = shares('usedMs');
  const [firstHeld = 0, secondHeld = 0] = shares('throttledMs');
  const busy: Busy = {
    instanceCpu: Math.max(first, second),
    instanceThrottled: Math.max(firstHeld, secondHeld),
    databaseCpu: postgres,
    lockWait: mean('lock_wait'),
    lockHeld: mean('lock_held'),
    saving: mean('saving'),
    distribution: mean('distribution'),
    network: Math.min(...databaseAnswers),
    // The timer behind it fires every ten milliseconds, which is no delay.
    observerDelay: Math.max(0, delay.percentile(95) / 1e6 - 10),
  };
  report(
    `Full round, ${String(notes)} notes, ${String(people)} people, ${String(writers)} writing`,
    {
      'transactions sent': String(sent.size),
      'write batches': String(total('zukumi_lock_held_seconds_count')),
      'lock held, mean ms': mean('lock_held'),
      'lock held, p95 below ms': upperBound(before, after, 'lock_held', 0.95),
      'lock wait, mean ms': mean('lock_wait'),
      'saving, mean ms': mean('saving'),
      ...times('change visible, same instance', changes.ownInstance),
      ...times('change visible, other instance (Q-10)', changes.otherInstance),
      ...times('pointer visible (Q-11)', pointers),
      'connections lost': String(total('zukumi_connections_closed_total{reason="lost"}')),
      'one core used by instances, percent': `${first.toFixed(0)} and ${second.toFixed(0)}`,
      'instances held back, percent of the time': `${firstHeld.toFixed(1)} and ${secondHeld.toFixed(1)}`,
      'one core used by database and bus, percent': `${postgres.toFixed(0)} and ${valkey.toFixed(0)}`,
      'most memory of the instances, MB': `${memory.first.toFixed(0)} and ${memory.second.toFixed(0)}`,
      'most memory of database and bus, MB': `${memory.postgres.toFixed(0)} and ${memory.valkey.toFixed(0)}`,
      'distribution, mean ms': busy.distribution,
      ...times('answer of the database', databaseAnswers),
      ...times('answer of an instance', instanceAnswers),
      'delay of this program, p95 ms': busy.observerDelay,
      'most likely limit': limitOf(busy),
      'load of the machine': describeLoad(),
    },
  );
  const visible = percentile(changes.otherInstance, 0.95);
  const subject = `${String(notes)} notes, 100 people`;
  save(
    { requirement, subject, key: 'change visible', unit: 'ms', value: visible, limit },
    {
      ...{ requirement: 'Q-11', subject, key: 'pointer visible', unit: 'ms' },
      ...{ value: percentile(pointers, 0.95), limit: 150 },
    },
    { cause: limitOf(busy), requirement, subject, isMet: visible <= limit, busy },
  );
  expect(visible).toBeLessThanOrEqual(limit);
  expect(percentile(pointers, 0.95)).toBeLessThanOrEqual(150);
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
  doc.on('update', (update: Uint8Array) => updates.push(update));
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
function upperBound(
  before: readonly Map<string, number>[],
  after: readonly Map<string, number>[],
  name: string,
  share: number,
): number {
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
