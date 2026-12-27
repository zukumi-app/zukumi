import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { connect, type Socket } from 'node:net';
import type { Id } from '@zukumi/model';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import type { Client } from './support/client.ts';
import { startServer, type TestServer } from './support/server.ts';

const mebibyte = 1024 * 1024;

let server: TestServer;
let aylin: Client;
let jonas: Client;
let board: Id;
let connection: Socket;

beforeAll(async () => {
  server = await startServer();
  aylin = await server.signIn('aylin');
  jonas = await server.signIn('jonas');
  board = await aylin.createBoard();
});

afterEach(() => {
  connection.destroy();
});

afterAll(async () => {
  await server.close();
});

interface RawAnswer {
  readonly status: number;
  readonly body: unknown;
  readonly isLast: boolean;
}

/** A connection the test keeps, as the entry does between requests of different people. */
async function open(): Promise<() => Promise<RawAnswer>> {
  const { hostname, port } = new URL(server.url);
  connection = connect(Number(port), hostname);
  // The server may close it while the test still sends.
  connection.on('error', () => undefined);
  let received = Buffer.alloc(0);
  let isClosed = false;
  connection.on('data', (part: Buffer) => {
    received = Buffer.concat([received, part]);
    connection.emit('news');
  });
  connection.on('close', () => {
    isClosed = true;
    connection.emit('news');
  });
  await once(connection, 'connect');
  return async () => {
    for (;;) {
      const start = received.indexOf('\r\n\r\n') + 4;
      const head = received.subarray(0, start).toString();
      const end = start + Number(/^content-length: (\d+)/im.exec(head)?.[1]);
      if (start > 4 && received.length >= end) {
        const body = JSON.parse(received.subarray(start, end).toString()) as unknown;
        received = received.subarray(end);
        const isLast = /^connection: close/im.test(head);
        return { status: Number(head.slice(9, 12)), body, isLast };
      }
      if (isClosed) throw new Error('The connection has ended before the whole answer');
      await new Promise((resolve) => connection.once('news', resolve));
    }
  };
}

function ask(client: Client, method: string, path: string, ...headers: string[]): void {
  const { host, origin } = new URL(server.url);
  const lines = [`host: ${host}`, `origin: ${origin}`, `cookie: ${client.cookie}`, ...headers];
  connection.write([`${method} ${path} HTTP/1.1`, ...lines, '', ''].join('\r\n'));
}

const pathOfPicture = (): string => `/api/boards/${board}/media/${randomUUID()}`;

it.each([
  ['a picture above the limit', 413, 'image/png', 16 * mebibyte, () => aylin],
  ['a picture as large as twice the limit', 413, 'image/png', 30 * mebibyte, () => aylin],
  ['a type nobody takes', 415, 'application/pdf', mebibyte, () => aylin],
  ['a picture from somebody without access', 404, 'image/png', 5 * mebibyte, () => jonas],
])(
  'B8: with %s should answer in full and take the next request on the same connection',
  async (_case, status, type, size, sender) => {
    const next = await open();
    ask(
      sender(),
      'PUT',
      pathOfPicture(),
      `content-type: ${type}`,
      `content-length: ${String(size)}`,
    );
    connection.write(Buffer.alloc(size));

    const refused = await next();
    ask(jonas, 'GET', '/api/me');
    const answered = await next();

    expect(refused).toMatchObject({ status, body: { status }, isLast: false });
    expect(answered).toMatchObject({ status: 200, body: { person: { name: 'Jonas Perlich' } } });
  },
);

it('B8: with a picture above the limit in parts of unknown number should do the same', async () => {
  const next = await open();
  ask(aylin, 'PUT', pathOfPicture(), 'content-type: image/png', 'transfer-encoding: chunked');
  for (let part = 0; part < 16; part += 1) {
    connection.write(`${mebibyte.toString(16)}\r\n`);
    connection.write(Buffer.alloc(mebibyte));
    connection.write('\r\n');
  }
  connection.write('0\r\n\r\n');

  const refused = await next();
  ask(jonas, 'GET', '/api/me');

  expect(refused).toMatchObject({ status: 413, isLast: false });
  expect(await next()).toMatchObject({ status: 200 });
});

it('B8: with far too much JSON should answer in full', async () => {
  const next = await open();
  const size = `content-length: ${String(5 * mebibyte)}`;
  ask(aylin, 'POST', '/api/boards', 'content-type: application/json', size);
  connection.write(Buffer.alloc(5 * mebibyte, ' '));

  expect(await next()).toMatchObject({ status: 413, body: { code: 'payload_too_large' } });
});

it.each([
  ['above the limit', 413, 15 * mebibyte + 1, () => aylin],
  ['without access', 404, 1, () => jonas],
])(
  'B8: with a picture %s that trickles in without an end should answer and close the connection',
  async (_case, status, size, sender) => {
    const next = await open();
    const closed = new Promise((resolve) => connection.once('close', resolve));
    const length = `content-length: ${String(100 * mebibyte)}`;
    ask(sender(), 'PUT', pathOfPicture(), 'content-type: image/png', length);
    connection.write(Buffer.alloc(size));
    // Too seldom for a part to cross the answer. That would take the answer along.
    const trickle = setInterval(() => connection.write('.'), 700);

    const refused = await next().finally(() => {
      clearInterval(trickle);
    });

    expect(refused).toMatchObject({ status, isLast: true });
    await closed;
  },
);
