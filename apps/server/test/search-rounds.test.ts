import { randomUUID } from 'node:crypto';
import type { Id, Transaction } from '@zukumi/model';
import { searchResultsSchema } from '@zukumi/model/service';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, newText, richText, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { hiddenNote, save, startRound } from './support/rounds.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

const announcementMs = 5_000;
let server: TestServer;
/** Owns the board and leads the round. */
let aylin: Client;
/** Writes a hidden note. */
let jonas: Client;

beforeEach(async () => {
  server = await startServer();
  [aylin, jonas] = await Promise.all([server.signIn('aylin'), server.signIn('jonas')]);
});

afterEach(async () => {
  await server.close();
});

async function writeOpenly(board: Id, ...transactions: Transaction[]): Promise<void> {
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.submit(accountOf('aylin'), transactions);
}

/** The search learns of changes with it. */
async function takeSnapshot(board: Id): Promise<void> {
  const { copy } = await server.app.get(Documents).follow(board, () => undefined);
  await copy.saveSnapshot();
}

async function found(client: Client, text: string): Promise<string[]> {
  const { boards } = await client.get(`/api/search?text=${text}`, searchResultsSchema);
  return boards.flatMap(({ hits }) => hits.map((hit) => hit.text));
}

it('SVE-02 AK3: with a hidden note written should let nobody find it, not even its writer', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const note = randomUUID();
  await writeOpenly(board, transaction(newNote(note), newText(note, 'Ladder in the shed')));
  const writer = await LiveConnection.join(jonas, board);
  const { id: round } = await startRound(aylin, board);
  server.advanceTime(announcementMs);
  const { status } = await save(
    writer,
    hiddenNote(round, { content: richText('Ladder on the roof') }),
  );
  await takeSnapshot(board);

  const hits = [await found(aylin, 'ladder'), await found(jonas, 'ladder')];

  writer.socket.terminate();
  expect(status).toBe('saved');
  expect(hits).toEqual([['Ladder in the shed'], ['Ladder in the shed']]);
});
