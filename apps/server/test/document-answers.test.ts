import { randomUUID } from 'node:crypto';
import { request, type IncomingHttpHeaders } from 'node:http';
import { gunzipSync } from 'node:zlib';
import { boardDocumentSchema, type Id } from '@zukumi/model';
import { boardPreviewSchema } from '@zukumi/model/service';
import { expect, it } from 'vitest';
import { Documents } from '../src/document/documents.ts';
import { newNote, newText, textOf, transaction } from './support/changes.ts';
import { LiveConnection } from './support/live.ts';
import { startServer, type TestServer } from './support/server.ts';
import {
  aylin,
  boardWithNote,
  find,
  other,
  prepareTests,
  read,
  server,
  write,
} from './document-setup.ts';

prepareTests();

const secret = 'Confidential draft';

it('with the document should answer compressed and with its stand as tag', async () => {
  const { board, note } = await boardWithNote();

  const { headers, body } = await rawDocument(board, { 'accept-encoding': 'gzip' });

  const document = boardDocumentSchema.parse(JSON.parse(gunzipSync(body).toString()));
  expect(headers).toMatchObject({
    'content-encoding': 'gzip',
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    vary: 'accept-encoding',
    etag: `"${document.epoch}-1"`,
  });
  expect(document.objects.map(({ id }) => id)).toEqual([note]);
});

it('with a client that accepts no compression should answer uncompressed', async () => {
  const { board } = await boardWithNote();

  const { headers, body } = await rawDocument(board, { 'accept-encoding': 'identity' });

  expect(headers['content-encoding']).toBeUndefined();
  expect(boardDocumentSchema.parse(JSON.parse(body.toString())).seq).toBe(1);
});

it('with the current document known should answer without content', async () => {
  const { board } = await boardWithNote();
  const { headers } = await rawDocument(board, {});

  const answer = await rawDocument(board, { 'if-none-match': headers.etag ?? '' });

  expect(answer.status).toBe(304);
  expect(answer.body).toHaveLength(0);
});

it('with an outdated document known should answer with the new one', async () => {
  const { board, note } = await boardWithNote();
  const { headers } = await rawDocument(board, {});
  await write(board, [transaction({ op: 'set', object: note, props: { x: 1 } })]);

  const { status } = await rawDocument(board, { 'if-none-match': headers.etag ?? '' });

  expect(status).toBe(200);
});

it('BRD-01 AK2: with many objects should preview at most 200, without author and text state', async () => {
  const board = await aylin.createBoard();
  await write(board, [transaction(...Array.from({ length: 250 }, () => newNote(randomUUID())))]);

  const { objects } = await aylin.get(`/api/boards/${board}/preview`, boardPreviewSchema);

  expect(objects).toHaveLength(200);
  expect(objects.every((object) => 'author' in object.props && object.props.author === null)).toBe(
    true,
  );
  expect(objects.every((object) => textOf(object).state === '')).toBe(true);
});

it('BRD-01 AK2: with a board nobody has open should preview it without keeping it', async () => {
  const { board, note } = await boardWithNote();

  const { objects } = await (
    await other.signIn('aylin')
  ).get(`/api/boards/${board}/preview`, boardPreviewSchema);

  expect(objects.map(({ id }) => id)).toEqual([note]);
});

it('BRD-01 AK5: with the current preview known should answer without reading the board', async () => {
  const { board } = await boardWithNote();
  const path = `/api/boards/${board}/preview`;
  const { headers } = await aylin.request('GET', path);
  const known = { headers: { 'if-none-match': headers.get('etag') ?? '' } };

  const same = await aylin.request('GET', path, known);
  await write(board, [transaction(newNote(randomUUID()))]);
  const changed = await aylin.request('GET', path, known);

  expect(same.status).toBe(304);
  expect(changed.status).toBe(200);
});

it('B17: with text written and deleted should find it in no answer', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction(newText(note, secret))]);
  const written = textOf(find(await read(board), note));
  await write(board, [transaction(newText(note, 'Final', written))]);

  const answers = await Promise.all([
    aylin.request('GET', `/api/boards/${board}/document`),
    aylin.request('GET', `/api/boards/${board}/preview`),
  ]);

  expect(containsText(written, secret)).toBe(true);
  expect(answers.map(({ status }) => status)).toEqual([200, 200]);
  expect(answers.some(({ body }) => containsText(body, 'Final'))).toBe(true);
  expect(answers.some(({ body }) => containsText(body, secret))).toBe(false);
});

it('SVE-04 AK3: with a note deleted should send nothing of it to whoever opens the board', async () => {
  const { board, note } = await boardWithNote();
  const kept = randomUUID();
  await write(board, [
    transaction(newText(note, secret), newNote(kept)),
    transaction({ op: 'delete', object: note }),
  ]);

  const connection = await LiveConnection.join(aylin, board);

  const { body } = await aylin.request('GET', `/api/boards/${board}/document`);
  connection.socket.terminate();
  const loaded = [body, connection.messages];
  expect(boardDocumentSchema.parse(body).objects.map(({ id }) => id)).toEqual([kept]);
  expect(containsText(loaded, secret)).toBe(false);
  expect(containsText(loaded, note)).toBe(false);
});

it('B17: with a restart after deleting text should find it neither in answers nor in the snapshot', async () => {
  const { board, note } = await boardWithNote();
  await write(board, [transaction(newText(note, secret))]);
  const written = textOf(find(await read(board), note));
  await write(board, [transaction(newText(note, 'Final', written))]);
  const restarted = await startServer({ databaseUrl: server.databaseUrl });

  const document = await read(board, restarted);
  const catchUp = await catchUpFrom(restarted, board);

  await write(board, [transaction({ op: 'set', object: note, props: { x: 1 } })], {
    instance: restarted,
  });
  await restarted.close();
  const snapshot = await server.database
    .selectFrom('board_snapshot')
    .selectAll()
    .where('board_id', '=', board)
    .executeTakeFirstOrThrow();
  expect(containsText(document, 'Final')).toBe(true);
  expect(containsText(catchUp, 'Final')).toBe(true);
  expect(containsText(snapshot, 'Final')).toBe(true);
  expect(containsText([document, catchUp, snapshot], secret)).toBe(false);
});

async function catchUpFrom(instance: TestServer, board: Id): Promise<unknown> {
  const { epoch } = await read(board, instance);
  const followed = await instance.app.get(Documents).follow(board, () => undefined);
  followed.leave();
  return followed.copy.read((contents) => contents.catchUp({ epoch, seq: 0 }));
}

/** Looks into every string, also into those that carry bytes. */
function containsText(value: unknown, text: string): boolean {
  if (typeof value === 'string') {
    return value.includes(text) || Buffer.from(value, 'base64').includes(text);
  }
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).some((part) => containsText(part, text))
  );
}

interface RawAnswer {
  readonly status: number | undefined;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
}

/** Without the automatic decompression of `fetch`. */
function rawDocument(board: Id, headers: Record<string, string>): Promise<RawAnswer> {
  return new Promise((resolve, reject) => {
    request(
      new URL(`/api/boards/${board}/document`, server.url),
      { headers: { cookie: aylin.cookie, ...headers } },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });
        response.on('end', () => {
          resolve({
            status: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    )
      .on('error', reject)
      .end();
  });
}
