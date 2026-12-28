import { randomUUID } from 'node:crypto';
import type { Id, Operation } from '@zukumi/model';
import {
  ownVotesSchema,
  problemSchema,
  voteInfoSchema,
  workshopStateSchema,
  type OwnVotes,
  type VoteInfo,
  type VoteStart,
  type WorkshopState,
} from '@zukumi/model/service';
import { z } from 'zod';
import { newNote, transaction } from './changes.ts';
import type { Answer, Client } from './client.ts';
import { LiveConnection } from './live.ts';
import { accountOf, startServer, type TestServer } from './server.ts';

export const minute = 60_000;

export const day = 24 * 60 * minute;

export const voteListSchema = z.object({
  items: z.array(voteInfoSchema),
  next: z.string().nullable(),
});

export let server: TestServer;

/** Owns the boards. */
export let aylin: Client;

export let jonas: Client;

/** May comment. */
export let mira: Client;

/** May only view. */
export let emil: Client;

export async function change(board: Id, ...operations: Operation[]): Promise<void> {
  const connection = await LiveConnection.join(aylin, board);
  connection.send({ type: 'transactions', transactions: [transaction(...operations)] });
  const { results } = await connection.next('results');
  connection.socket.terminate();
  if (results[0]?.status !== 'accepted') throw new Error('The change was refused');
}

/** A board with some notes and people with all rights. */
export async function boardWithNotes(count: number): Promise<{ board: Id; notes: Id[] }> {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  await aylin.share(board, accountOf('mira'), 'comment');
  await aylin.share(board, accountOf('emil'), 'view');
  const notes = Array.from({ length: count }, () => randomUUID());
  if (count > 0) await change(board, ...notes.map((note) => newNote(note)));
  return { board, notes };
}

export function startVote(
  board: Id,
  changes: Partial<VoteStart> = {},
  client: Client = aylin,
): Promise<Answer> {
  const settings: VoteStart = {
    question: 'Which first?',
    perPerson: 3,
    perObject: 1,
    guestsMayVote: true,
    frame: null,
    durationMs: null,
    endsAt: null,
    ...changes,
  };
  return client.request('POST', `/api/boards/${board}/votes`, { body: settings });
}

export async function openVote(board: Id, changes: Partial<VoteStart> = {}): Promise<Id> {
  const { body } = await startVote(board, changes);
  return voteInfoSchema.parse(body).id;
}

interface OpenVote {
  readonly board: Id;
  readonly vote: Id;
}

export function give(
  client: Client,
  { board, vote }: OpenVote,
  object: Id,
  votes = 1,
): Promise<Answer> {
  const path = `/api/boards/${board}/votes/${vote}/choices/${object}`;
  return client.request('PUT', path, { body: { votes } });
}

export function ownVotes(client: Client, board: Id, vote: Id): Promise<OwnVotes> {
  return client.get(`/api/boards/${board}/votes/${vote}/own`, ownVotesSchema);
}

export async function close(board: Id, vote: Id): Promise<VoteInfo> {
  const { body } = await aylin.request('POST', `/api/boards/${board}/votes/${vote}/close`);
  return voteInfoSchema.parse(body);
}

export function stateFor(client: Client, board: Id): Promise<WorkshopState> {
  return client.get(`/api/boards/${board}/workshop`, workshopStateSchema);
}

export function codeOf({ body }: Answer): string {
  return problemSchema.parse(body).code;
}

export const requests = {
  list: ['GET', '', undefined],
  start: [
    'POST',
    '',
    {
      question: 'Mine?',
      perPerson: 1,
      perObject: 1,
      guestsMayVote: true,
      frame: null,
      durationMs: null,
      endsAt: null,
    },
  ],
  own: ['GET', '/{vote}/own', undefined],
  choose: ['PUT', '/{vote}/choices/{note}', { votes: 1 }],
  done: ['PUT', '/{vote}/done', undefined],
  'not done': ['DELETE', '/{vote}/done', undefined],
  close: ['POST', '/{vote}/close', undefined],
} as const;

export type RequestName = keyof typeof requests;

export async function ask(
  client: Client,
  name: RequestName,
  { board, vote, note }: OpenVote & { readonly note: Id },
): Promise<number> {
  const [method, path, body] = requests[name];
  const target = path.replace('{vote}', vote).replace('{note}', note);
  const { status } = await client.request(method, `/api/boards/${board}/votes${target}`, {
    ...(body !== undefined && { body }),
  });
  return status;
}

export async function setUp(): Promise<void> {
  server = await startServer();
  [aylin, jonas, mira, emil] = await Promise.all([
    server.signIn('aylin'),
    server.signIn('jonas'),
    server.signIn('mira'),
    server.signIn('emil'),
  ]);
}

export async function tearDown(): Promise<void> {
  await server.close();
}
