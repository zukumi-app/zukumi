import { beforeEach, expect, it, vi } from 'vitest';
import { jonas, mira, openTab, pass, TestServer } from './test-support';
import { createNote } from './test-support/session-steps';

let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

it('ZUG-10 AK3: with the access taken away should end and say why', async () => {
  const { session } = await openTab(server, { person: jonas });
  await pass();

  server.board.changeRight(jonas.account, 'none');
  await pass();

  expect(session.state.connection).toEqual({ type: 'ended', reason: 'no_access' });
});

it('ZUG-10 AK4: with a lower right should pass it on at once and accept no more changes', async () => {
  const { session } = await openTab(server, { person: jonas });
  await pass();

  server.board.changeRight(jonas.account, 'view');
  await pass();
  const note = createNote(session);

  expect(session.state.right).toBe('view');
  expect(session.view.get(note)).toBeUndefined();
});

it('ZUG-03 AK2: with somebody else signed in meanwhile should send nothing for them and keep it until the person is back', async () => {
  let current = mira;
  const { session, queue } = await openTab(server, {
    ports: { openSocket: (events) => server.socketFor(current, 0)(events) },
  });
  await pass();
  server.disconnect();
  const note = createNote(session);
  current = jonas;
  server.isReachable = true;
  session.reconnect();
  await pass(1000);
  const during = {
    connection: session.state.connection,
    waiting: (await queue.load()).queued.length,
    isSent: server.board.state.objects.has(note),
  };

  current = mira;
  session.reconnect();
  await pass(1000);

  const ended = { type: 'ended', reason: 'signed_out' };
  expect(during).toEqual({ connection: ended, waiting: 1, isSent: false });
  expect(server.board.state.objects.get(note)?.props).toMatchObject({ author: mira.account });
  expect((await queue.load()).queued).toEqual([]);
});

it('ZUG-03 AK2: with the session ended should keep changes and send them after signing in', async () => {
  const { session } = await openTab(server, { refusal: 'signed_out' });
  await pass();
  server.disconnect();
  const note = createNote(session);
  await pass(1000);
  expect(session.state.connection).toEqual({ type: 'ended', reason: 'signed_out' });

  server.isReachable = true;
  session.reconnect();
  await pass();

  expect(server.board.state.objects.has(note)).toBe(true);
});
