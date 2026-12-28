import { randomUUID } from 'node:crypto';
import type { Id } from '@zukumi/model';
import {
  ownVotesSchema,
  restOf,
  voteInfoSchema,
  workshopStateSchema,
  type AgendaStep,
  type WorkshopState,
} from '@zukumi/model/service';
import { afterEach, beforeEach, expect, inject, it } from 'vitest';
import { BreakableLink } from './support/breakable-link.ts';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { Processes, type ServerProcess } from './support/processes.ts';
import { accountOf, createDemoDatabase, signIn } from './support/server.ts';

const minute = 60_000;
let databaseUrl: string;
let bus: BreakableLink;
let processes: Processes;
let first: ServerProcess;
let second: ServerProcess;
let aylin: Client;
let jonas: Client;
let board: Id;

// Two real processes with one database, as in the local stack.
beforeEach(async () => {
  databaseUrl = await createDemoDatabase();
  bus = await BreakableLink.to(inject('busUrl'));
  processes = await Processes.create();
  [first, second] = await Promise.all([
    processes.startServer(databaseUrl, { VALKEY_URL: bus.url }),
    processes.startServer(databaseUrl, { VALKEY_URL: bus.url }),
  ]);
  aylin = await signIn(first.url, 'aylin');
  jonas = await signIn(second.url, 'jonas');
  board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
});

afterEach(async () => {
  await processes.cleanUp();
  await bus.cut();
});

function stateFor(client: Client): Promise<WorkshopState> {
  return client.get(`/api/boards/${board}/workshop`, workshopStateSchema);
}

/** Compared by the clock of each server, as every browser does it. */
function endIn({ timer, serverTime }: WorkshopState): number {
  if (timer === null) throw new Error('There is no timer');
  return restOf(timer, Date.parse(serverTime)) ?? Infinity;
}

it('WRK-03 AK2: with a timer started on one instance should show the same rest on the other', async () => {
  const startedAt = performance.now();
  await jonas.request('PUT', `/api/boards/${board}/workshop/timer`, {
    body: { durationMs: 5 * minute },
  });

  const [here, there] = await Promise.all([stateFor(jonas), stateFor(aylin)]);

  const passed = performance.now() - startedAt;
  expect(there.timer).toEqual(here.timer);
  expect(Math.abs(endIn(here) - endIn(there))).toBeLessThan(1_000);
  expect(5 * minute - endIn(there)).toBeLessThanOrEqual(passed + 1);
});

it('WRK-03 AK2: with no bus should still tell the other instance within a second', async () => {
  const observer = await LiveConnection.join(aylin, board);
  await observer.next('workshop');
  await bus.cut();
  const startedAt = performance.now();

  await jonas.request('PUT', `/api/boards/${board}/workshop/timer`, {
    body: { durationMs: 5 * minute },
  });

  const { state } = await observer.next('workshop', (message) => message.state.timer !== null);
  expect(performance.now() - startedAt).toBeLessThan(1_000);
  expect(state.timer).toEqual((await stateFor(jonas)).timer);
});

it('WRK-01 AK3: with the instance of the moderator gone should let somebody else take over', async () => {
  await jonas.request('PUT', `/api/boards/${board}/workshop/timer`, {
    body: { durationMs: 10 * minute },
  });
  await aylin.share(board, accountOf('mira'), 'edit');
  second.child.kill('SIGKILL');
  await second.exited;
  const later = await processes.startServer(databaseUrl, {
    TEST_TIME_OFFSET_MS: String(2 * minute + 1_000),
  });
  const mira = await signIn(later.url, 'mira');

  const { status } = await mira.request('PUT', `/api/boards/${board}/workshop/moderator`, {
    body: { person: accountOf('mira') },
  });

  const state = await stateFor(mira);
  expect(status).toBe(200);
  expect(state.moderator).toMatchObject({ person: { id: accountOf('mira') }, isAway: false });
  expect(endIn(state)).toBeGreaterThan(7 * minute);
  expect(endIn(state)).toBeLessThan(8 * minute);
});

it('WRK-02 AK3: with two instances going on at once should start one step', async () => {
  const steps = [1, 2, 3].map((number): AgendaStep => ({
    id: randomUUID(),
    brief: `Step ${String(number)}`,
    frame: null,
    durationMs: null,
    tools: null,
    activity: { type: 'open' },
  }));
  await aylin.request('PUT', `/api/boards/${board}/workshop/agenda`, {
    headers: { 'if-match': '"0"' },
    body: { steps },
  });
  const elsewhere = await signIn(second.url, 'aylin');

  const answers = await Promise.all(
    [aylin, elsewhere].map((client) =>
      client.request('POST', `/api/boards/${board}/workshop/agenda/next`, { body: { from: null } }),
    ),
  );

  expect(answers.map(({ status }) => status).toSorted((a, b) => a - b)).toEqual([200, 409]);
  expect((await stateFor(jonas)).agenda.current).toBe(steps[0]?.id);
});

it('WRK-07 AK1: with votes in two tabs on two instances should never exceed the number', async () => {
  const notes = Array.from({ length: 10 }, () => randomUUID());
  const connection = await LiveConnection.join(aylin, board);
  connection.send({
    type: 'transactions',
    transactions: [transaction(...notes.map((note) => newNote(note)))],
  });
  await connection.next('results');
  const { body } = await aylin.request('POST', `/api/boards/${board}/votes`, {
    body: {
      question: 'Which first?',
      perPerson: 3,
      perObject: 1,
      guestsMayVote: true,
      frame: null,
      durationMs: null,
      endsAt: null,
    },
  });
  const { id: vote } = voteInfoSchema.parse(body);
  const tabs = [jonas, await signIn(first.url, 'jonas')];

  const answers = await Promise.all(
    notes.flatMap((note) =>
      tabs.map((tab) =>
        tab.request('PUT', `/api/boards/${board}/votes/${vote}/choices/${note}`, {
          body: { votes: 1 },
        }),
      ),
    ),
  );

  const [here, there] = await Promise.all(
    tabs.map((tab) => tab.get(`/api/boards/${board}/votes/${vote}/own`, ownVotesSchema)),
  );
  expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([200, 409]));
  expect(here).toMatchObject({ left: 0, isDone: true });
  expect(here?.choices).toHaveLength(3);
  expect(there).toEqual(here);
});
