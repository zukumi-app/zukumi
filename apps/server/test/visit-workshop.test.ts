import { randomUUID } from 'node:crypto';
import {
  boardDetailsSchema,
  idSchema,
  voteInfoSchema,
  workshopStateSchema,
  type HiddenNoteDraft,
  type Id,
} from '@zukumi/model';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { HiddenNotes } from '../src/rounds/hidden-notes.ts';
import { Ballots } from '../src/votes/ballots.ts';
import { newNote, richText, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const minute = 60_000;
const look = { format: 'normal', scale: 1, color: 'straw' } as const;
let server: TestServer;
/** Owner of the organization, on the board only with a reason. */
let mira: Client;
/** Owner of the team, moderates. */
let aylin: Client;
/** Member of the team, may edit and moderate. */
let emil: Client;
let board: Id;
let note: Id;

beforeEach(async () => {
  server = await startServer();
  [mira, aylin, emil] = await Promise.all([
    server.signIn('mira'),
    server.signIn('aylin'),
    server.signIn('emil'),
  ]);
  const team = idSchema.parse(
    await created(aylin, '/api/teams', { name: 'Club', color: 'ocean', sign: 'leaf' }),
  );
  await aylin.request('PUT', `/api/teams/${team}/members/${accountOf('emil')}`, {
    body: { role: 'member' },
  });
  const { body } = await aylin.request('POST', '/api/boards', {
    headers: { 'idempotency-key': randomUUID() },
    body: { name: 'Plans', language: 'en', place: { type: 'team', team, project: null } },
  });
  board = boardDetailsSchema.parse(body).id;
  note = randomUUID();
  const { copy, leave } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.submit(accountOf('aylin'), [transaction(newNote(note))]);
  leave();
  const given = await mira.request('POST', `/api/boards/${board}/reason`, {
    body: { reason: 'security' },
  });
  expect(given.status).toBe(204);
});

afterEach(async () => {
  await server.close();
});

async function created(client: Client, path: string, body: unknown): Promise<unknown> {
  const answer = await client.request('POST', path, { body });
  return (answer.body as { id?: unknown }).id;
}

async function startVote(): Promise<Id> {
  const rules = { question: 'Which first?', perPerson: 3, perObject: 1, guestsMayVote: true };
  const { body } = await aylin.request('POST', `/api/boards/${board}/votes`, {
    body: { ...rules, frame: null, durationMs: null, endsAt: null },
  });
  return voteInfoSchema.parse(body).id;
}

async function startRound(): Promise<Id> {
  const rect = { x: 0, y: 0, width: 2000, height: 2000 };
  const { body } = await aylin.request('POST', `/api/boards/${board}/rounds`, {
    body: {
      center: { x: 0, y: 0 },
      area: { type: 'view', rect },
      durationMs: null,
      names: 'shown',
      others: 'count',
      look: null,
    },
  });
  const { round } = workshopStateSchema.parse(body);
  if (round === null) throw new Error('The round did not start');
  return round.id;
}

/** What the server answers to a hidden note with this text. */
async function hide(client: Client, round: Id, text: string): Promise<string[]> {
  const connection = await LiveConnection.join(client, board);
  const draft: HiddenNoteDraft = {
    ...{ round, id: randomUUID(), version: 1, look },
    place: { x: 100, y: 100 },
    content: richText(text),
  };
  connection.send({ type: 'hidden_note', note: draft });
  const { results } = await connection.next('hidden_results');
  connection.socket.terminate();
  return results.map(({ status }) => status);
}

/** Long enough for anybody who may moderate to take over. */
function letModeratorGoAway(): void {
  server.advanceTime(3 * minute);
}

/** The answer to the administration and to a member who may edit. */
async function answersTo(method: string, path: string, body?: unknown): Promise<number[]> {
  const statuses: number[] = [];
  for (const client of [mira, emil]) {
    const { status } = await client.request(method, `/api/boards/${board}${path}`, {
      ...(body !== undefined && { body }),
    });
    statuses.push(status);
  }
  return statuses;
}

it('ZUG-10 AK5: with a reason for an hour should not let the administration reveal a round', async () => {
  const round = await startRound();
  letModeratorGoAway();

  const answers = await answersTo('POST', `/rounds/${round}/reveal`);

  expect(answers).toEqual([403, 200]);
});

it('ZUG-10 AK5, SVE-03 AK1: with a reason for an hour should leave no version and no event that names the administration', async () => {
  const kept = idSchema.parse(
    await created(aylin, `/api/boards/${board}/versions`, { name: 'Before' }),
  );
  await emil.request('POST', `/api/boards/${board}/versions`, { body: { name: null } });
  const rename = { name: 'Audited' };

  const answers = [
    await answersTo('POST', '/versions', rename),
    await answersTo('POST', '/versions', { name: null }),
    await answersTo('PATCH', `/versions/${kept}`, rename),
    await answersTo('POST', `/versions/${kept}/restore`),
  ];

  const [versions, events] = await Promise.all([
    server.database.selectFrom('board_version').select('created_by as by').execute(),
    server.database.selectFrom('board_event').select('person_id as by').execute(),
  ]);
  expect(answers).toEqual([
    [403, 201],
    [403, 201],
    [403, 200],
    [403, 200],
  ]);
  expect(versions).toContainEqual({ by: accountOf('emil') });
  expect([...versions, ...events]).not.toContainEqual({ by: accountOf('mira') });
});

it('ZUG-10 AK5: with a reason for an hour should not let the administration end a vote', async () => {
  const vote = await startVote();
  letModeratorGoAway();

  const answers = await answersTo('POST', `/votes/${vote}/close`);

  expect(answers).toEqual([403, 200]);
});

it('ZUG-10 AK5: with a reason for an hour should not let anybody hand the moderation to the administration', async () => {
  await startVote();
  const handOver = async (person: 'mira' | 'emil') => {
    const { status } = await aylin.request('PUT', `/api/boards/${board}/workshop/moderator`, {
      body: { person: accountOf(person) },
    });
    return status;
  };

  const answers = [await handOver('mira'), await handOver('emil')];

  expect(answers).toEqual([400, 200]);
});

it('ZUG-10 AK5: with a reason for an hour should not let the administration vote', async () => {
  const vote = await startVote();

  const answers = await answersTo('PUT', `/votes/${vote}/choices/${note}`, { votes: 1 });

  expect(answers).toEqual([403, 200]);
});

it('ZUG-10 AK5: with a reason for an hour should not let the administration report as done writing', async () => {
  const round = await startRound();

  const answers = await answersTo('PUT', `/rounds/${round}/done`);

  expect(answers).toEqual([403, 204]);
});

it('ZUG-10 AK5: with a reason for an hour should not let the administration write hidden notes', async () => {
  const round = await startRound();

  const answers = [await hide(mira, round, 'Tent'), await hide(emil, round, 'Tent')];

  expect(answers).toEqual([['forbidden'], ['saved']]);
});

it('ZUG-10 AK5: with a reason for an hour should refuse a hidden note of the administration before its text', async () => {
  const round = await startRound();
  const tooLong = 'a'.repeat(12_001);

  const answers = [await hide(mira, round, tooLong), await hide(emil, round, tooLong)];

  expect(answers).toEqual([['forbidden'], ['limit_reached']]);
});

it('ZUG-10 AK5: with a reason for an hour should not wait for the administration to vote or write', async () => {
  const people = [accountOf('aylin'), accountOf('emil'), accountOf('mira')];
  const vote = await startVote();
  await startRound();
  const round = await server.database.selectFrom('round').selectAll().executeTakeFirstOrThrow();

  const voting = await server.app.get(Ballots).progress(board, { id: vote, perPerson: 3 }, people);
  const writing = await server.app.get(HiddenNotes).progressOf(round, people);

  expect([voting.total, writing.total]).toEqual([2, 2]);
});
