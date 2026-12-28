import { once } from 'node:events';
import { createServer, type Server } from 'node:net';
import { Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, createPool } from './database.ts';

const greeting = [message('R', Buffer.alloc(4)), message('Z', Buffer.from('I'))];
const answer = [message('C', Buffer.from('SELECT 0\0')), message('Z', Buffer.from('I'))];
let server: Server;

/** A message of the protocol of PostgreSQL. */
function message(type: string, content: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeInt32BE(content.length + length.length);
  return Buffer.concat([Buffer.from(type), length, content]);
}

/** Accepts every connection, but never answers a question on the first one. */
beforeEach(async () => {
  Logger.overrideLogger(false);
  let connections = 0;
  server = createServer((socket) => {
    connections += 1;
    const isSilent = connections === 1;
    socket.once('data', () => {
      socket.write(Buffer.concat(greeting));
      socket.on('data', () => {
        if (!isSilent) socket.write(Buffer.concat(answer));
      });
    });
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
});

afterEach(() => {
  server.close();
});

it('with a connection that falls silent should give it up and go on with a new one', async () => {
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No port assigned');
  const url = `postgres://somebody@127.0.0.1:${String(address.port)}/nothing`;
  const database = connect(url, createPool(url, 50));
  const ask = () => sql`select`.execute(database);

  const answers = [await Promise.allSettled([ask()]), await Promise.allSettled([ask()])].flat();

  await database.destroy();
  expect(answers).toMatchObject([
    { status: 'rejected', reason: { message: 'Connection terminated after a long silence' } },
    { status: 'fulfilled' },
  ]);
});
