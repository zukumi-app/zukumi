import { limits, type Id } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import { jonas, MemoryQueue, mira, openTab, pass, TestServer, type TestTab } from './test-support';
import { createNote, move, xOf } from './test-support/session-steps';

let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

it('ZUS-04 AK1: with the connection lost should go on and count the waiting objects', async () => {
  const { session } = await openTab(server);
  await pass();
  server.disconnect();

  const note = createNote(session);
  move(session, note, 50);
  createNote(session);
  await pass(3000);

  expect(session.state).toMatchObject({ status: 'offline', waitingObjects: 2 });
  expect(xOf(session, note)).toBe(50);
});

it('ZUS-04 AK1: with nothing heard for ten seconds should say so at once', async () => {
  const { session } = await openTab(server);
  await pass();
  server.isReachable = false;

  await pass(9_000);
  const before = session.state.status;
  await pass(1_000);

  expect([before, session.state.status]).toEqual(['saved', 'offline']);
});

it('ZUS-04 AK3: with the connection back should save every change exactly once', async () => {
  const { session, queue } = await openTab(server);
  await pass();
  server.disconnect();
  const note = createNote(session);
  move(session, note, 50);
  await pass(5000);

  server.isReachable = true;
  await pass(12_000);

  expect(server.board.entries).toHaveLength(2);
  expect(server.board.state.objects.get(note)?.props.x).toBe(50);
  expect(session.state).toMatchObject({ status: 'saved', waitingObjects: 0 });
  expect(queue.queued.size).toBe(0);
});

it('ZUS-04 AK3: with the answer lost after saving should not repeat the change', async () => {
  const { session } = await openTab(server);
  await pass();
  server.losesAnswers = true;
  const note = createNote(session);
  await pass(100);
  expect(server.board.entries).toHaveLength(1);
  server.disconnect();
  server.losesAnswers = false;
  server.isReachable = true;

  await pass(2000);

  expect(server.board.entries).toHaveLength(1);
  expect(session.view.get(note)).toBeDefined();
  expect(session.state.waitingObjects).toBe(0);
});

it('ZUS-04 AK2: with the page reloaded should still have the waiting changes', async () => {
  const queue = new MemoryQueue();
  const first = await openTab(server, { queue });
  await pass();
  server.disconnect();
  const note = createNote(first.session);
  await pass(100);
  first.session.stop();
  server.isReachable = true;

  const second = await openTab(server, { queue });

  expect(second.session.view.get(note)).toBeDefined();
  await pass();
  expect(server.board.state.objects.has(note)).toBe(true);
  expect(queue.queued.size).toBe(0);
});

/** Mira moves a note offline to 11, and Jonas meanwhile to 22. */
async function moveBoth(): Promise<{ offline: TestTab; note: Id }> {
  const first = await openTab(server);
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const note = createNote(first.session);
  await pass();
  first.session.stop();
  const offline = await openTab(server);
  await pass();
  server.disconnect();
  move(offline.session, note, 11);
  server.isReachable = true;
  second.session.reconnect();
  await pass(100);
  move(second.session, note, 22);
  return { offline, note };
}

it('ZUS-04 AK4: with a newer value of someone else should keep that and report the own as overruled', async () => {
  const { offline, note } = await moveBoth();

  await pass(3000);

  expect(xOf(offline.session, note)).toBe(22);
  expect(offline.session.state.overruled).toEqual([
    { object: note, props: ['x'], cause: 'changed' },
  ]);
});

it('ZUS-04 AK3: with the right to edit gone should keep an old change undecided', async () => {
  const queue = new MemoryQueue();
  const first = await openTab(server, { queue });
  await pass();
  server.disconnect();
  createNote(first.session, 70);
  await pass(100);
  first.session.stop();
  await pass(limits.entryRetentionMs);
  server.isReachable = true;
  const { session } = await openTab(server, { queue });
  await pass();
  const { undecided } = session.state;
  server.board.changeRight(mira.account, 'view');
  await pass();

  await session.adopt(undecided[0]?.transaction.id ?? '', { x: 0, y: 0 });
  await pass();

  expect(undecided).toHaveLength(1);
  expect(session.state.undecided).toEqual(undecided);
  expect(queue.queued.size).toBe(1);
});

it('with changes older than the server remembers should ask instead of sending them', async () => {
  const queue = new MemoryQueue();
  const first = await openTab(server, { queue });
  await pass();
  server.disconnect();
  const note = createNote(first.session, 70);
  await pass(100);
  first.session.stop();
  await pass(limits.entryRetentionMs);
  server.isReachable = true;

  const { session } = await openTab(server, { queue });
  await pass();

  expect(session.state.undecided).toHaveLength(1);
  expect(server.board.state.objects.has(note)).toBe(false);
  await session.adopt(session.state.undecided[0]?.transaction.id ?? '', { x: 0, y: 0 });
  await pass();
  expect(session.state.undecided).toEqual([]);
  expect([...server.board.state.objects.values()].map(({ props }) => props.x)).toEqual([70]);
  expect(queue.queued.size).toBe(0);
});

it('with a tab open for longer than the server remembers should ask instead of sending', async () => {
  const { session, queue, events } = await openTab(server);
  await pass();
  server.disconnect();
  const old = createNote(session, 70);
  vi.setSystemTime(Date.now() + limits.entryRetentionMs + 1);
  const recent = createNote(session, 90);

  server.isReachable = true;
  session.reconnect();
  await pass();

  expect(events.loaded).toHaveBeenCalledTimes(1);
  expect(session.state.undecided.map(({ transaction }) => transaction.operations)).toEqual([
    [expect.objectContaining({ op: 'create', object: old })],
  ]);
  expect(session.view.get(old)).toBeUndefined();
  expect([...server.board.state.objects.keys()]).toEqual([recent]);
  expect(queue.queued.size).toBe(1);
});

it('with another epoch should load the board again and ask about what waits', async () => {
  const { session, events } = await openTab(server);
  await pass();
  createNote(session);
  await pass();
  server.disconnect();
  createNote(session);
  server.board.startNewEpoch();
  server.isReachable = true;

  await pass(3000);

  expect(events.loaded).toHaveBeenCalledTimes(2);
  expect(session.state.undecided).toHaveLength(1);
  expect(session.state.connection.type).toBe('live');
});

it('ZUS-04 AK4: with the overruled changes read should not name them again', async () => {
  const { offline } = await moveBoth();
  await pass(3000);
  const before = offline.session.state.overruled.length;

  offline.session.acknowledgeOverruled();

  expect(before).toBe(1);
  expect(offline.session.state.overruled).toEqual([]);
});

it('with a board that cannot be loaded again at once should try once more', async () => {
  const loadDocument = vi.fn(() => server.loadDocument());
  const { session, events } = await openTab(server, { ports: { loadDocument } });
  await pass();
  loadDocument.mockRejectedValueOnce(new Error('offline'));

  server.board.startNewEpoch();
  await pass(3000);

  expect(loadDocument).toHaveBeenCalledTimes(3);
  expect(events.loaded).toHaveBeenCalledTimes(2);
  expect(session.state.connection.type).toBe('live');
});

it('with the network back while the board is loaded again should not fall behind', async () => {
  const late = Promise.withResolvers<undefined>();
  const loadDocument = vi.fn(() => server.loadDocument());
  const { session } = await openTab(server, { ports: { loadDocument } });
  const other = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  loadDocument.mockImplementationOnce(async () => {
    const document = await server.loadDocument();
    await late.promise;
    return document;
  });
  server.board.startNewEpoch();
  await pass(3000);

  session.reconnect();
  await pass(100);
  const note = createNote(other.session);
  await pass(100);
  late.resolve(undefined);
  await pass(100);

  expect(session.state.connection.type).toBe('live');
  expect(session.view.get(note)).toBeDefined();
});

it('ZUS-04 AK3: with the board loaded again before an old change is decided should ask only once', async () => {
  const { session } = await openTab(server);
  await pass();
  server.disconnect();
  createNote(session);
  server.board.startNewEpoch();
  server.isReachable = true;
  await pass(3000);
  const { undecided } = session.state;

  server.board.startNewEpoch();
  await pass(3000);

  expect(undecided).toHaveLength(1);
  expect(session.state.undecided).toEqual(undecided);
});
