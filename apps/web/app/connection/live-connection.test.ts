import { PROTOCOL_VERSION, type ServerMessage } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { LiveConnection, type FinalReason, type SocketEvents } from './live-connection';

const stand = { epoch: '00000000-0000-4000-8000-000000000001', seq: 3 };
const catchUp: ServerMessage = { type: 'catch_up', stand, objects: [], deleted: [] };

let sockets: { events: SocketEvents; sent: unknown[]; isClosed: boolean }[];
let refusal: FinalReason | null;
let explain: () => Promise<FinalReason | null>;
const receive = vi.fn<(message: ServerMessage) => void>();

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  refusal = null;
  explain = () => Promise.resolve(refusal);
  receive.mockReset();
  return () => {
    vi.useRealTimers();
  };
});

function connect(): LiveConnection {
  const connection = new LiveConnection({
    openSocket: (events) => {
      const sent: unknown[] = [];
      const socket = { events, sent, isClosed: false };
      sockets.push(socket);
      return {
        send: (text) => {
          socket.sent.push(JSON.parse(text));
        },
        close: () => {
          socket.isClosed = true;
        },
      };
    },
    stand: () => stand,
    receive,
    stateChanged: () => undefined,
    explainRefusal: () => explain(),
    random: () => 1,
  });
  connection.connect();
  return connection;
}

function say(message: unknown): void {
  sockets.at(-1)?.events.received(JSON.stringify(message));
}

function goLive(): void {
  sockets.at(-1)?.events.opened();
  say(catchUp);
}

it('with an open connection should greet with version and stand', () => {
  connect();

  sockets[0]?.events.opened();

  expect(sockets[0]?.sent).toEqual([{ type: 'hello', protocol: PROTOCOL_VERSION, stand }]);
});

it('with the difference received should be live and send, before that not', () => {
  const connection = connect();
  const presence = { pointer: null, selection: [], writing: null, moving: null };
  sockets[0]?.events.opened();
  connection.send({ type: 'presence', presence });

  say(catchUp);
  connection.send({ type: 'presence', presence });

  expect(connection.state.type).toBe('live');
  expect(sockets[0]?.sent).toHaveLength(2);
});

it('ZUS-05 AK3: with a lost connection should try again after 0.4 s and then wait longer', () => {
  connect();
  goLive();
  sockets[0]?.events.closed();
  vi.advanceTimersByTime(399);
  expect(sockets).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(sockets).toHaveLength(2);
  sockets[1]?.events.closed();

  vi.advanceTimersByTime(799);
  expect(sockets).toHaveLength(2);
  vi.advanceTimersByTime(1);

  expect(sockets).toHaveLength(3);
});

it('with ten seconds of silence should start over', () => {
  const connection = connect();
  goLive();
  vi.advanceTimersByTime(9_000);
  say({ type: 'alive' });
  vi.advanceTimersByTime(9_999);
  expect(connection.state.type).toBe('live');

  vi.advanceTimersByTime(1);

  expect(connection.state.type).toBe('waiting');
  expect(sockets[0]?.isClosed).toBe(true);
});

it('with signs of life but no difference for half a minute should try again', () => {
  const connection = connect();
  sockets[0]?.events.opened();
  const sayAlive = setInterval(() => {
    say({ type: 'alive' });
  }, 4_000);
  vi.advanceTimersByTime(29_999);
  expect(connection.state.type).toBe('connecting');

  vi.advanceTimersByTime(1);

  clearInterval(sayAlive);
  expect(connection.state.type).toBe('waiting');
  expect(sockets[0]?.isClosed).toBe(true);
  vi.advanceTimersByTime(400);
  expect(sockets).toHaveLength(2);
});

it('with a board that is live for longer should not count the time to arrive', () => {
  const connection = connect();
  goLive();
  const sayAlive = setInterval(() => {
    say({ type: 'alive' });
  }, 4_000);

  vi.advanceTimersByTime(60_000);

  clearInterval(sayAlive);
  expect(connection.state.type).toBe('live');
});

it('with a type from a newer server should ignore it', () => {
  const connection = connect();
  goLive();

  say({ type: 'confetti' });

  expect(connection.state.type).toBe('live');
  expect(receive).toHaveBeenCalledTimes(1);
});

it.each([
  [
    'a known type with wrong content',
    () => {
      say({ type: 'access', right: 'everything' });
    },
  ],
  ['no JSON', () => sockets[0]?.events.received('{')],
  [
    'a gap in the entries',
    () => {
      receive.mockImplementation(() => {
        throw new Error('missing');
      });
      say({ type: 'entries', entries: [] });
    },
  ],
])('with %s should start over', (_case, act) => {
  const connection = connect();
  goLive();

  act();

  expect(connection.state.type).toBe('waiting');
});

it('with a server that shuts down should return after the time it names', () => {
  connect();
  goLive();
  say({ type: 'bye', reason: 'shutting_down', retryAfterMs: 1500 });

  vi.advanceTimersByTime(1499);
  expect(sockets).toHaveLength(1);
  vi.advanceTimersByTime(1);

  expect(sockets).toHaveLength(2);
});

it.each(['no_access', 'protocol_unsupported', 'too_many_connections', 'board_full'] as const)(
  'with the goodbye %s should not try again on its own',
  (reason) => {
    const connection = connect();
    goLive();

    say({ type: 'bye', reason, retryAfterMs: null });
    vi.advanceTimersByTime(60_000);

    expect(connection.state).toEqual({ type: 'ended', reason });
    expect(sockets).toHaveLength(1);
  },
);

it('ZUG-03 AK1: with the session ended should stop', async () => {
  refusal = 'signed_out';
  const connection = connect();
  goLive();

  say({ type: 'bye', reason: 'signed_out', retryAfterMs: null });
  await vi.advanceTimersByTimeAsync(60_000);

  expect(connection.state).toEqual({ type: 'ended', reason: 'signed_out' });
});

it('ZUG-03 AK1: with the same person signed in again in another tab should reconnect', async () => {
  const connection = connect();
  goLive();

  say({ type: 'bye', reason: 'signed_out', retryAfterMs: null });
  await vi.advanceTimersByTimeAsync(400);
  goLive();

  expect(sockets).toHaveLength(2);
  expect(connection.state.type).toBe('live');
});

it('with a refused attempt should ask for the reason and stop if it is final', async () => {
  refusal = 'no_access';
  const connection = connect();

  sockets[0]?.events.closed();
  await vi.advanceTimersByTimeAsync(20_000);

  expect(connection.state).toEqual({ type: 'ended', reason: 'no_access' });
});

it('with the page closed should not come back', () => {
  const connection = connect();
  goLive();

  connection.stop();
  sockets[0]?.events.closed();
  vi.advanceTimersByTime(60_000);

  expect(sockets).toHaveLength(1);
});

it('with a connection already on its way should not open a second one', () => {
  const connection = connect();

  connection.connect();

  expect(sockets).toHaveLength(1);
});

it('with the page closed before the connection was there should not greet any more', () => {
  const connection = connect();
  connection.stop();

  sockets[0]?.events.opened();
  vi.advanceTimersByTime(60_000);

  expect(sockets).toHaveLength(1);
  expect(sockets[0]?.sent).toEqual([]);
});

it('ZUS-05 AK3: with a server that names no time to return should wait as after any other loss', () => {
  connect();
  goLive();
  say({ type: 'bye', reason: 'shutting_down', retryAfterMs: null });

  vi.advanceTimersByTime(399);
  const before = sockets.length;
  vi.advanceTimersByTime(1);

  expect([before, sockets.length]).toEqual([1, 2]);
});

it('ZUS-04 AK3: with a late answer about an earlier attempt should go on with the present one', async () => {
  const late = Promise.withResolvers<FinalReason | null>();
  explain = () => late.promise;
  const connection = connect();
  sockets[0]?.events.closed();
  await vi.advanceTimersByTimeAsync(60_000);
  const attempts = sockets.length;

  late.resolve('signed_out');
  await vi.advanceTimersByTimeAsync(0);

  expect(attempts).toBeGreaterThan(1);
  expect(connection.state.type).toBe('connecting');
  expect(sockets.at(-1)?.isClosed).toBe(false);
});

it('with a damaged object in the difference should pass on the rest and stay connected', () => {
  const connection = connect();
  sockets[0]?.events.opened();
  const damaged = { id: '00000000-0000-4000-8000-000000000009', kind: 'note', props: {} };

  say({ ...catchUp, objects: [damaged] });

  expect(receive).toHaveBeenCalledExactlyOnceWith({ ...catchUp, unreadable: [damaged.id] });
  expect(connection.state.type).toBe('live');
});
