import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import type { ServerMessage } from '@zukumi/model';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import type { Session } from '../identity/sessions.ts';
import { Connection } from './connection.ts';

const session: Session = {
  hash: Buffer.alloc(32),
  secret: Buffer.alloc(32),
  person: { id: randomUUID(), name: 'Aylin Torun', color: 'violet', label: null },
  role: 'member',
  organization: randomUUID(),
  board: null,
  expiresAt: new Date(0),
};

const mebibyte = 1024 * 1024;

class FakeSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  readonly sent: ServerMessage[] = [];
  readonly close = vi.fn();
  readonly ping = vi.fn();
  readonly terminate = vi.fn();
  readonly pause = vi.fn();
  readonly resume = vi.fn();

  send(data: Buffer): void {
    this.sent.push(JSON.parse(data.toString()) as ServerMessage);
  }
}

let socket: FakeSocket;
let connection: Connection;

beforeEach(() => {
  vi.useFakeTimers();
  socket = new FakeSocket();
  // Only the part of the socket that a connection uses.
  connection = new Connection(socket as unknown as WebSocket, session, 'edit');
});

afterEach(() => {
  connection.release();
  vi.useRealTimers();
});

it('with four seconds of silence should show that it is alive', () => {
  vi.advanceTimersByTime(4_000);

  expect(socket.sent).toEqual([{ type: 'alive' }]);
});

it('with a message in between should start counting again', () => {
  vi.advanceTimersByTime(3_000);
  connection.send({ type: 'reload' });

  vi.advanceTimersByTime(3_900);

  expect(socket.sent).toEqual([{ type: 'reload' }]);
});

it('with a goodbye should send nothing afterwards', () => {
  connection.end('no_access', null);

  connection.send({ type: 'reload' });

  expect(socket.sent).toEqual([{ type: 'bye', reason: 'no_access', retryAfterMs: null }]);
  expect(socket.close).toHaveBeenCalledOnce();
  expect(connection.endedBecause).toBe('no_access');
});

it('with an unanswered question should drop the connection', () => {
  connection.enter('live');
  connection.checkResponse();

  connection.checkResponse();

  expect(socket.terminate).toHaveBeenCalledOnce();
});

it('with every question answered should keep the connection', () => {
  connection.enter('live');
  for (let count = 0; count < 5; count += 1) {
    connection.checkResponse();
    socket.emit('pong');
  }

  expect(socket.terminate).not.toHaveBeenCalled();
});

it('with nobody saying hello should drop the connection although it answers', () => {
  connection.checkResponse();
  socket.emit('pong');

  connection.checkResponse();

  expect(socket.terminate).toHaveBeenCalledOnce();
});

it('B8: with more than may be read at once should stop reading and go on by itself', () => {
  connection.received(4 * mebibyte);
  const before = socket.pause.mock.calls.length;

  connection.received(mebibyte);

  vi.advanceTimersByTime(499);
  const early = socket.resume.mock.calls.length;
  vi.advanceTimersByTime(1);
  expect([before, socket.pause.mock.calls.length]).toEqual([0, 1]);
  expect([early, socket.resume.mock.calls.length]).toEqual([0, 1]);
  expect(socket.sent).toEqual([]);
});

it('B8: with more arriving although nothing is read should wait for all of it', () => {
  connection.received(5 * mebibyte);
  connection.received(mebibyte);

  vi.advanceTimersByTime(999);

  expect(socket.resume).not.toHaveBeenCalled();
});

it('with a goodbye while nothing is read should read again, so that the end arrives', () => {
  connection.received(5 * mebibyte);

  connection.end('no_access', null);

  expect(socket.resume).toHaveBeenCalledOnce();
  expect(socket.resume.mock.invocationCallOrder[0]).toBeLessThan(
    socket.close.mock.invocationCallOrder[0] ?? 0,
  );
});

it('with the socket closed while nothing is read should not touch it again', () => {
  connection.received(5 * mebibyte);

  connection.release();

  vi.advanceTimersByTime(10_000);
  expect(socket.resume).not.toHaveBeenCalled();
});

it('with something received but no answer yet should keep the connection', () => {
  connection.enter('live');
  connection.checkResponse();
  connection.received(1);

  connection.checkResponse();

  expect(socket.terminate).not.toHaveBeenCalled();
});

it('B8: with a browser that does not keep up should drop the connection', () => {
  socket.bufferedAmount = 33 * 1024 * 1024;

  connection.send({ type: 'reload' });

  expect(socket.sent).toEqual([]);
  expect(socket.terminate).toHaveBeenCalledOnce();
});
