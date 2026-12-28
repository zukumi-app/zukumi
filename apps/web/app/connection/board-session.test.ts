import { emptyTextField, limits, plainText } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it, vi } from 'vitest';
import { jonas, MemoryQueue, newId, noteProps, openTab, pass, TestServer } from './test-support';
import { createNote, move, contentOf, xOf } from './test-support/session-steps';

let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

it('ZUS-01 AK1: with two people on two instances should show each other the changes', async () => {
  const first = await openTab(server);
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();

  const note = createNote(first.session, 40);
  await pass();

  expect(xOf(second.session, note)).toBe(40);
  expect(second.events.changed).toHaveBeenLastCalledWith(new Set([note]));
});

it('with a change should show it before the server knows it', async () => {
  const { session, events } = await openTab(server);

  const note = createNote(session);

  expect(session.view.get(note)).toBeDefined();
  expect(events.changed).toHaveBeenLastCalledWith(new Set([note]));
  expect(server.board.state.objects.size).toBe(0);
});

it('ZUS-05 AK4: with a change on its way should not say "saved" until it is confirmed', async () => {
  const { session } = await openTab(server);
  await pass();
  expect(session.state.status).toBe('saved');

  createNote(session);

  expect(session.state.status).toBeNull();
  await pass();
  expect(session.state.status).toBe('saved');
});

it('ZUS-05 AK4: with a change still being put together should not say "saved" until it is confirmed or given up', async () => {
  const { session } = await openTab(server);
  await pass();
  const status = () => session.state.status;
  const { promise: change, resolve: make } = Promise.withResolvers<undefined>();
  const { promise: nothing, reject: giveUp } = Promise.withResolvers<undefined>();

  const made = session.prepare(
    change.then(() => {
      createNote(session);
    }),
  );
  const givenUp = session.prepare(nothing);
  const seen = [status()];
  await pass(1_000);
  seen.push(status());
  giveUp(new Error('missing'));
  await expect(givenUp).rejects.toThrow('missing');
  seen.push(status());
  make(undefined);
  await made;
  seen.push(status());
  await pass(2_000);

  expect([...seen, status()]).toEqual([null, 'saving', 'saving', null, 'saved']);
});

it('with the board closed while a change is still being put together should say nothing more', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const { promise: change, resolve: make } = Promise.withResolvers<undefined>();
  const made = session.prepare(change.then(() => undefined));
  session.stop();
  events.stateChanged.mockClear();

  make(undefined);
  await made;
  await pass(5_000);

  expect(events.stateChanged).not.toHaveBeenCalled();
});

it('ZUS-07 AK1: with a new note should count as not saved until the server has confirmed it', async () => {
  const { session } = await openTab(server);
  await pass();
  server.disconnect();
  const note = createNote(session);
  await pass(3000);
  const whileOffline = session.isUnsaved(note);

  server.isReachable = true;
  await pass(12_000);
  move(session, note, 50);

  // A change of something the server knows does not count.
  expect([whileOffline, session.isUnsaved(note)]).toEqual([true, false]);
});

it('ZUS-05 AK1: with one refused change should save the others', async () => {
  const { session, events } = await openTab(server);
  await pass();
  session.perform({
    operations: [{ op: 'set', object: createNote(session), props: { x: 'left' } }],
  });

  const note = createNote(session, 5);
  await pass();

  expect(events.rejected).toHaveBeenCalledExactlyOnceWith('invalid');
  expect(server.board.state.objects.has(note)).toBe(true);
});

it('ZUS-04 AK2: with an earlier change still being stored should store the next one at once', async () => {
  const queue = new MemoryQueue();
  const { session } = await openTab(server, { queue });
  await pass();
  server.disconnect();
  const save = vi.spyOn(queue, 'save').mockReturnValue(Promise.withResolvers<never>().promise);
  createNote(session);
  await pass();

  createNote(session);

  expect(save).toHaveBeenCalledTimes(2);
});

it('with a storage that fails should say so and still save on the server', async () => {
  const queue = new MemoryQueue();
  queue.save = () => Promise.reject(new Error('full'));
  const { session, events } = await openTab(server, { queue });
  await pass();

  const note = createNote(session);
  await pass();

  expect(events.storageFailed).toHaveBeenCalled();
  expect(server.board.state.objects.has(note)).toBe(true);
});

it('BRD-03 AK2: with everything deleted again should not count as untouched, also after reopening', async () => {
  const { session } = await openTab(server);
  await pass();
  expect(session.isUntouched).toBe(true);
  const object = newId();
  session.perform({ operations: [{ op: 'create', object, kind: 'note', props: noteProps() }] });
  session.perform({ operations: [{ op: 'delete', object }] });
  await pass();

  const reopened = await openTab(server);
  await pass();

  expect(reopened.session.view.size).toBe(0);
  expect(reopened.session.isUntouched).toBe(false);
});

it('OBJ-06 AK4: with a line erased should make the change depend on that line', async () => {
  const queue = new MemoryQueue();
  const { session } = await openTab(server, { queue });
  await pass();
  server.disconnect();
  const [line, piece] = [newId(), newId()];
  const create = { op: 'create', object: piece, kind: 'note', props: noteProps() } as const;

  session.perform({ operations: [{ op: 'delete', object: line }, create], onlyIf: [line] });
  await pass();

  const [waiting] = queue.queued.values();
  expect(waiting?.transaction.onlyIf).toEqual([line]);
});

it('Q-05: with a change of several transactions should show and store it once, and save all of it', async () => {
  const { session, events, queue } = await openTab(server);
  await pass();
  const save = vi.spyOn(queue, 'save');
  events.changed.mockClear();
  const objects = Array.from({ length: 2 * limits.textUpdatesPerTransaction + 1 }, () => newId());
  const content = contentOf('Saw');

  session.perform({
    operations: [
      ...objects.map((object) => ({
        ...{ op: 'create' as const, object, kind: 'note' as const },
        props: noteProps(),
      })),
      ...objects.map((object) => ({
        ...{ op: 'text' as const, object, field: 'text', generation: object },
        update: textUpdateFrom(content, emptyTextField(object)),
      })),
    ],
    texts: objects.map((object) => ({ object, field: 'text', content })),
  });

  expect(events.changed.mock.calls).toEqual([[new Set(objects)]]);
  expect(save.mock.calls.map(([{ put = [] }]) => put.length)).toEqual([3]);
  await pass(2_000);
  const saved = [...server.board.state.objects.values()];
  expect(saved.map(({ texts }) => plainText(texts['text']?.content ?? contentOf('')))).toEqual(
    objects.map(() => 'Saw'),
  );
  expect(queue.queued.size).toBe(0);
});
