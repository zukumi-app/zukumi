import type { Id } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import * as hiding from '../rounds/hidden-writing';
import { lockedByRound, openRound, RoundServer } from '../rounds/test-support';
import type { BoardSession } from './board-session';
import type { SessionPorts } from './session-contract';
import {
  jonas,
  mira,
  MemoryQueue,
  newId,
  noteProps,
  openTab,
  pass,
  TestServer,
} from './test-support';

let server: TestServer;
let rounds: RoundServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  rounds = new RoundServer();
  return () => {
    vi.useRealTimers();
  };
});

/** A board in view whose code for hidden notes is still on its way. */
async function openSlowly(queue = new MemoryQueue()) {
  const { promise, resolve, reject } = Promise.withResolvers<typeof hiding>();
  const loadHiding = vi.fn(() => promise);
  const openSocket = vi.fn(rounds.behind(server.socketFor(mira, 0)));
  const askAgain = vi.fn<SessionPorts['askAgain']>(() => Promise.resolve());
  const tab = await openTab(server, { queue, ports: { loadHiding, openSocket, askAgain } });
  const arrive = async (): Promise<void> => {
    resolve(hiding);
    await pass();
  };
  return { ...tab, arrive, askAgain, loadHiding, openSocket, reject };
}

function createNote(session: BoardSession, x = 0): Id {
  const object = newId();
  session.perform({
    operations: [{ op: 'create', object, kind: 'note', props: noteProps({ x }) }],
  });
  return object;
}

it('ZUS-05, Q-08: with notes made while code is still loading should show, keep and save them', async () => {
  const { session, queue, arrive, openSocket } = await openSlowly();

  const notes = [createNote(session), createNote(session, 300)];

  const early = { shown: [...session.view.ids()], kept: queue.queued.size };
  const attempts = openSocket.mock.calls.length;
  await arrive();
  expect(early).toEqual({ shown: notes, kept: 2 });
  expect(attempts).toBe(0);
  expect(server.board.document().objects.map(({ id }) => id)).toEqual(notes);
  expect(session.state).toMatchObject({ status: 'saved', waitingObjects: 0 });
});

it('ZUS-05, Q-08: with a note moved, deleted and brought back while code is still loading should save the result', async () => {
  const { session, arrive } = await openSlowly();
  const [kept, gone] = [createNote(session), createNote(session, 300)];

  session.perform({ operations: [{ op: 'set', object: kept, props: { x: 50 } }] });
  session.perform({ operations: [{ op: 'delete', object: kept }] });
  session.undo();
  session.perform({ operations: [{ op: 'delete', object: gone }] });

  await arrive();
  expect(server.board.document().objects).toMatchObject([{ id: kept, props: { x: 50 } }]);
});

it('WRK-04 AK2, AK8: with a round running and code still loading should hide the note and show nobody else', async () => {
  server.rules = [lockedByRound];
  rounds.change(openRound());
  const other = await openTab(server, {
    person: jonas,
    ports: { openSocket: rounds.behind(server.socketFor(jonas, 1)) },
  });
  const { session, arrive } = await openSlowly();

  const note = createNote(session);

  await arrive();
  await vi.dynamicImportSettled();
  await pass();
  expect(session.isHidden(note)).toBe(true);
  expect([...rounds.saved.keys()]).toEqual([note]);
  expect(server.board.entries).toEqual([]);
  expect([...other.session.view.ids()]).toEqual([]);
});

it('ZUS-04 AK2: with the page closed while code is still loading should have the note afterwards', async () => {
  const { session, queue } = await openSlowly();
  const note = createNote(session);
  session.stop();

  const again = await openTab(server, { queue });
  await pass();

  expect(again.session.view.get(note)).toBeDefined();
  expect(server.board.document().objects).toMatchObject([{ id: note }]);
});

it('ZUS-04 AK1: with the code failing to load once should try again without a question', async () => {
  const { session, askAgain, loadHiding, reject } = await openSlowly();
  const note = createNote(session);
  loadHiding.mockResolvedValue(hiding);

  reject(new Error('no network'));
  await pass(3_000);

  expect(askAgain).not.toHaveBeenCalled();
  expect(server.board.document().objects).toMatchObject([{ id: note }]);
  expect(session.state.status).toBe('saved');
});

it('ZUS-04 AK1: with the code failing to load twice should ask, and go on working until there is an answer', async () => {
  const { session, askAgain, loadHiding, reject } = await openSlowly();
  const { promise: answer, resolve: tryAgain } = Promise.withResolvers<undefined>();
  askAgain.mockImplementation(async () => {
    await answer;
  });
  loadHiding.mockRejectedValueOnce(new Error('no network')).mockResolvedValue(hiding);

  reject(new Error('no network'));
  await pass(10_000);
  const note = createNote(session);
  const meanwhile = { status: session.state.status, attempts: loadHiding.mock.calls.length };
  tryAgain(undefined);
  await pass();

  expect(meanwhile).toEqual({ status: 'offline', attempts: 2 });
  expect(askAgain.mock.calls).toEqual([[true]]);
  expect(server.board.document().objects).toMatchObject([{ id: note }]);
  expect(session.state.status).toBe('saved');
});

it('with the board left while the code fails to load should neither ask nor try again', async () => {
  const { session, askAgain, loadHiding, reject } = await openSlowly();

  session.stop();
  reject(new Error('no network'));
  await pass(10_000);

  expect(askAgain).not.toHaveBeenCalled();
  expect(loadHiding).toHaveBeenCalledTimes(1);
});

it('with the board left while code is still loading should not connect any more', async () => {
  const { session, arrive, openSocket } = await openSlowly();

  session.stop();
  await arrive();
  session.reconnect();
  await pass();

  expect(openSocket).not.toHaveBeenCalled();
});
