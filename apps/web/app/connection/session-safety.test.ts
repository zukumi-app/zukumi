import { limits, plainText, type Operation } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  jonas,
  MemoryQueue,
  mira,
  newId,
  openTab,
  pass,
  TestServer,
  noteProps,
} from './test-support';
import { contentOf, createNote, write } from './test-support/session-steps';

let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

it.each([
  ['arrives', () => server.loadDocument()],
  ['fails', () => Promise.reject(new Error('offline'))],
])('with the board left before its document %s should not connect again', async (_case, answer) => {
  const late = Promise.withResolvers<undefined>();
  const loadDocument = vi.fn(() => server.loadDocument());
  const openSocket = vi.fn(server.socketFor(mira, 0));
  const { session } = await openTab(server, { ports: { loadDocument, openSocket } });
  await pass();
  loadDocument.mockImplementationOnce(() => late.promise.then(answer));
  server.board.startNewEpoch();
  await pass(3_000);
  const before = openSocket.mock.calls.length;

  session.stop();
  late.resolve(undefined);
  await pass(60_000);

  expect(loadDocument).toHaveBeenCalledTimes(2);
  expect(openSocket).toHaveBeenCalledTimes(before);
});

/** Stores nothing new, while removing still works. */
function refuseNew(queue: MemoryQueue): void {
  const save = queue.save.bind(queue);
  queue.save = (change) =>
    (change.put ?? []).length > 0 ? Promise.reject(new Error('full')) : save(change);
}

it('ZUS-05 AK2: with a kept text inserted but not stored should still offer it, also after a reload', async () => {
  const queue = new MemoryQueue();
  const first = await openTab(server, { queue });
  await pass();
  server.disconnect();
  first.session.keepText(
    { object: newId(), field: 'text', content: contentOf('Ladder') },
    'deleted',
  );
  await pass();
  refuseNew(queue);

  await first.session.insertText(first.session.state.keptTexts[0]?.id ?? '', { x: 0, y: 0 });
  await pass();
  const offered = first.session.state.keptTexts;
  first.session.stop();
  server.isReachable = true;
  const second = await openTab(server, { queue });

  expect(offered.map(({ content }) => plainText(content))).toEqual(['Ladder']);
  expect(second.session.state.keptTexts).toEqual(offered);
});

it('ZUS-04 AK3: with an old change adopted but not stored should still offer it, also after a reload', async () => {
  const queue = new MemoryQueue();
  const first = await openTab(server, { queue });
  await pass();
  server.disconnect();
  createNote(first.session);
  server.board.startNewEpoch();
  server.isReachable = true;
  await pass(3_000);
  server.disconnect();
  const { undecided } = first.session.state;
  refuseNew(queue);

  await first.session.adopt(undecided[0]?.transaction.id ?? '', { x: 0, y: 0 });
  await pass();
  const offered = first.session.state.undecided;
  first.session.stop();
  server.isReachable = true;
  const second = await openTab(server, { queue });

  expect(undecided).toHaveLength(1);
  expect(offered).toEqual(undecided);
  expect(second.session.state.undecided).toEqual(undecided);
});

it('ZUS-05: with a storage that fails should count changes as safe once the server has them', async () => {
  const queue = new MemoryQueue();
  queue.save = () => Promise.reject(new Error('full'));
  const { session } = await openTab(server, { queue });
  await pass();
  server.disconnect();
  createNote(session);
  const safe = vi.fn();
  void session.whenSafe().then(safe);
  await pass();
  const before = safe.mock.calls.length;

  server.isReachable = true;
  await pass(5_000);

  expect(before).toBe(0);
  expect(safe).toHaveBeenCalledOnce();
});

it('OBJ-06 AK4: with long lines erased in several parts should keep every piece', async () => {
  const { session } = await openTab(server);
  await pass();
  const lines = [createNote(session), createNote(session), createNote(session)];
  await pass();
  const pieces = lines.map(() => Array.from({ length: 2_000 }, newId));
  const operations = lines.flatMap((line, index): Operation[] => [
    { op: 'delete', object: line },
    ...(pieces[index] ?? []).map((object): Operation => ({
      ...{ op: 'create', object, kind: 'note', props: noteProps() },
    })),
  ]);

  session.perform({ operations, onlyIf: lines });
  await pass();

  const saved = server.board.state.objects;
  expect(server.board.entries.length).toBeGreaterThan(lines.length + 1);
  expect(pieces.flat().filter((piece) => !saved.has(piece))).toEqual([]);
  expect(lines.filter((line) => saved.has(line))).toEqual([]);
});

it('ZFL-13: with an old text adopted into a changed note should take it back with one undo', async () => {
  const queue = new MemoryQueue();
  const first = await openTab(server, { queue });
  const other = await openTab(server, { person: jonas });
  await pass();
  const note = createNote(first.session);
  await pass();
  server.disconnect();
  write(first.session, note, 'old');
  await pass(100);
  first.session.stop();
  server.isReachable = true;
  other.session.reconnect();
  await pass(3_000);
  write(other.session, note, 'theirs');
  await pass();
  other.session.stop();
  await pass(limits.entryRetentionMs);
  const { session } = await openTab(server, { queue });
  await pass(3_000);
  const textIn = (): string =>
    plainText(session.view.get(note)?.texts['text']?.content ?? contentOf(''));

  await session.adopt(session.state.undecided[0]?.transaction.id ?? '', { x: 0, y: 0 });
  await pass();
  const adopted = textIn();
  session.undo();
  await pass();

  expect(adopted).toBe('old');
  expect(textIn()).toBe('theirs');
});
