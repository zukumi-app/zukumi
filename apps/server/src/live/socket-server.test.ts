import { once } from 'node:events';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { duplexPair, type Duplex } from 'node:stream';
import { limits } from '@zukumi/model';
import { expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { createSocketServer } from './socket-server.ts';

/** Both ends of a connection. Every piece the browser writes arrives as one of its own. */
async function connect(): Promise<{ readonly server: WebSocket; readonly browser: Duplex }> {
  const [socket, browser] = duplexPair();
  const request = new IncomingMessage(new Socket());
  request.method = 'GET';
  request.headers = {
    upgrade: 'websocket',
    'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
    'sec-websocket-version': '13',
  };
  browser.resume();
  const server = await new Promise<WebSocket>((resolve) => {
    createSocketServer().handleUpgrade(request, socket, Buffer.alloc(0), resolve);
  });
  return { server, browser };
}

/** Start of a text message. The key that hides it from proxies is zero, so it stays as it is. */
function startOfMessage(bytes: number): Buffer {
  const start = Buffer.alloc(14);
  start.set([0x81, 0xff]);
  start.writeUInt32BE(bytes, 6);
  return start;
}

function sendInPieces(browser: Duplex, bytes: number, pieces: number): void {
  browser.write(startOfMessage(bytes));
  const piece = Buffer.alloc(bytes / pieces, 'a');
  for (let count = 0; count < pieces; count += 1) browser.write(piece);
}

it('B8: with the largest message in pieces of 256 bytes should take it', async () => {
  const { server, browser } = await connect();
  const received = once(server, 'message');

  sendInPieces(browser, limits.messageBytes, limits.messageBytes / 256);

  expect(await received).toEqual([Buffer.alloc(limits.messageBytes, 'a'), false]);
});

it('B8: with a message in thousands of tiny pieces should end the connection', async () => {
  const { server, browser } = await connect();
  const refused = once(server, 'error');

  sendInPieces(browser, 8192, 8192);

  expect(await refused).toMatchObject([{ code: 'WS_ERR_TOO_MANY_BUFFERED_PARTS' }]);
});
