import { randomUUID } from 'node:crypto';
import { boardDocumentSchema, kinds, type Id, type TransactionResult } from '@zukumi/model';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { newNote, transaction } from './support/changes.ts';
import type { Client } from './support/client.ts';
import { LiveConnection } from './support/live.ts';
import { accountOf, startServer, type TestServer } from './support/server.ts';

let first: TestServer;
let second: TestServer;
/** Owns the board, on the first instance. */
let aylin: Client;
/** May edit, on the second instance. */
let jonas: Client;

beforeAll(async () => {
  first = await startServer();
  second = await startServer({ databaseUrl: first.databaseUrl });
  [aylin, jonas] = await Promise.all([first.signIn('aylin'), second.signIn('jonas')]);
});

afterAll(async () => {
  await Promise.all([first.close(), second.close()]);
});

async function take(
  connection: LiveConnection,
  pad: Id,
): Promise<{ readonly note: Id; readonly result: TransactionResult | undefined }> {
  const note = randomUUID();
  const change = transaction(newNote(note, { pad }));
  connection.send({ type: 'transactions', transactions: [change] });
  const isAnswer = (result: TransactionResult): boolean => result.transaction === change.id;
  const { results } = await connection.next('results', (message) => message.results.some(isAnswer));
  return { note, result: results.find(isAnswer) };
}

it('NOT-09 AK2, AK3: with two people taking a note at once should give each their own, whatever limit is stored', async () => {
  const board = await aylin.createBoard();
  await aylin.share(board, accountOf('jonas'), 'edit');
  const [here, there] = [
    await LiveConnection.join(aylin, board),
    await LiveConnection.join(jonas, board),
  ];
  const pad = randomUUID();
  const props = { ...kinds.pad.defaults(), x: 0, y: 0, order: 'V00000', limit: 1 };
  const lay = transaction({ op: 'create', object: pad, kind: 'pad', props });
  here.send({ type: 'transactions', transactions: [lay] });
  await there.next('entries');

  const [own, other] = await Promise.all([take(here, pad), take(there, pad)]);
  const again = await take(there, pad);

  const { objects } = await aylin.get(`/api/boards/${board}/document`, boardDocumentSchema);
  for (const { socket } of [here, there]) socket.terminate();
  const authors = objects.flatMap((object) =>
    object.kind === 'note' ? [[object.id, object.props.author]] : [],
  );
  expect(Object.fromEntries(authors)).toEqual({
    [own.note]: accountOf('aylin'),
    [other.note]: accountOf('jonas'),
    [again.note]: accountOf('jonas'),
  });
  expect(again.result).toMatchObject({ status: 'accepted' });
});
