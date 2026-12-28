import { randomUUID } from 'node:crypto';
import type { Id, Transaction } from '@zukumi/model';
import { searchResultsSchema, type SearchResults } from '@zukumi/model/service';
import { sql } from 'kysely';
import { vi } from 'vitest';
import { Documents } from '../../src/document/documents.ts';
import { newNote, newText, transaction } from './changes.ts';
import { idIn, type Client } from './client.ts';
import { accountOf, startServer, type TestServer } from './server.ts';
import { saying, startThread } from './talk.ts';

export let server: TestServer;

/** Owner of the organization. */
export let mira: Client;

export let aylin: Client;

export let emil: Client;

/** Guest of the organization. */
export let lotte: Client;

export function search(client: Client, text: string, cursor?: string): Promise<SearchResults> {
  const query = new URLSearchParams({ text, ...(cursor !== undefined && { cursor }) });
  return client.get(`/api/search?${query.toString()}`, searchResultsSchema);
}

/** Texts that were found, by the name of the board. */
export async function found(client: Client, text: string): Promise<Record<string, string[]>> {
  const { boards } = await search(client, text);
  return Object.fromEntries(
    boards.map(({ board, hits }) => [board.name, hits.map((hit) => hit.text).toSorted()]),
  );
}

/** Saves the transactions together. Stays on the board, because leaving it would take a snapshot. */
export async function change(board: Id, ...transactions: Transaction[]): Promise<void> {
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  const results = await copy.submit(accountOf('aylin'), transactions);
  if (results.some(({ status }) => status !== 'accepted')) throw new Error('A change was refused');
}

/** The search finds changes with it. An instance does it by itself. */
export async function takeSnapshot(board: Id): Promise<void> {
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.saveSnapshot();
}

export async function writeNote(board: Id, text: string): Promise<Id> {
  const note = randomUUID();
  await change(board, transaction(newNote(note), newText(note, text)));
  await takeSnapshot(board);
  return note;
}

/** A team of Aylin with a project. */
export async function gardenClub(): Promise<Id> {
  const made = await aylin.request('POST', '/api/teams', {
    body: { name: 'Garden club', color: 'ocean', sign: 'leaf' },
  });
  const team = idIn(made);
  await aylin.request('POST', `/api/teams/${team}/projects`, { body: { name: 'Garden 2027' } });
  return team;
}

export const commentOn = (note: Id, text: string, board: Id): ReturnType<typeof startThread> =>
  startThread(aylin, board, saying(text), { type: 'object', object: note });

export const deletionOf = (object: Id): Transaction => transaction({ op: 'delete', object });

export const restorationOf = (object: Id): Transaction => transaction({ op: 'restore', object });

// Servers that do not know the search, during an update

/** What such a server does not do. */
export const forgetNotes = (): Promise<unknown> =>
  sql`delete from board_text_outdated`.execute(server.database);

export async function prepare(): Promise<void> {
  server = await startServer();
  [mira, aylin, emil, lotte] = await Promise.all([
    server.signIn('mira'),
    server.signIn('aylin'),
    server.signIn('emil'),
    server.signIn('lotte'),
  ]);
}

export async function reset(): Promise<void> {
  vi.useRealTimers();
  await server.close();
}
