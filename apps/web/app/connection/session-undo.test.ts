import { emptyTextField, limits, type Operation } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it, vi } from 'vitest';
import { jonas, newId, noteProps, openTab, pass, TestServer } from './test-support';
import { createNote, move, contentOf, xOf } from './test-support/session-steps';

let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

it('with undo and redo should take a change back and repeat it', async () => {
  const { session } = await openTab(server);
  await pass();
  const note = createNote(session, 10);
  move(session, note, 90);
  await pass();

  session.undo();
  expect(xOf(session, note)).toBe(10);
  session.redo();
  await pass();

  expect(server.board.state.objects.get(note)?.props.x).toBe(90);
});

it('ZFL-13: with every own step should say so, and not for steps of others or nothing to undo', async () => {
  const [{ session, events }, other] = [
    await openTab(server),
    await openTab(server, { person: jonas, instance: 1 }),
  ];
  await pass();

  const counts = [
    () => session.undo(),
    () => createNote(session, 10),
    () => createNote(other.session, 20),
    () => session.undo(),
    () => session.redo(),
  ].map((act) => {
    act();
    return events.stepped.mock.calls.length;
  });
  await pass();

  expect(counts).toEqual([0, 1, 1, 2, 3]);
  expect(events.stepped).toHaveBeenCalledTimes(3);
});

it('BRD-06: with objects the server has added for the person should take them back as one step', async () => {
  const [{ session, events }, other] = [await openTab(server), await openTab(server)];
  await pass();
  const notes = [createNote(other.session, 10), createNote(other.session, 20)];
  await vi.advanceTimersByTimeAsync(0);
  for (const { transaction } of other.queue.queued.values()) session.expect(transaction.id);
  const isTakenOver = session.takeOver(notes);
  await pass();
  await isTakenOver;
  expect(notes.map((note) => xOf(session, note))).toEqual([10, 20]);

  session.undo();
  await pass();

  expect(notes.filter((note) => server.board.state.objects.has(note))).toEqual([]);
  expect(session.undo()).toBeNull();
  expect(events.othersChanged).not.toHaveBeenCalled();
});

it('with a gesture above the limit should split it and take it back as one', async () => {
  const { session } = await openTab(server);
  await pass();
  const operations = Array.from({ length: limits.operationsPerTransaction + 1 }, () => ({
    op: 'create' as const,
    object: newId(),
    kind: 'note' as const,
    props: noteProps(),
  }));
  session.perform({ operations });
  await pass(500);
  expect(server.board.entries).toHaveLength(2);

  session.undo();
  await pass(500);

  expect(server.board.state.objects.size).toBe(0);
}, 30_000);

it('NOT-06 AK2: with 500 notes and their texts created at once should take all of them back in one step', async () => {
  const { session } = await openTab(server);
  await pass();
  const notes = Array.from({ length: 500 }, newId);
  const operations = notes.flatMap((object): Operation[] => {
    const field = emptyTextField(object);
    const update = textUpdateFrom(contentOf('Bread'), field);
    return [
      { op: 'create', object, kind: 'note', props: noteProps() },
      { op: 'text', object, field: 'text', generation: field.generation, update },
    ];
  });
  session.perform({ operations });
  await pass(500);
  expect(server.board.state.objects.size).toBe(500);

  session.undo();
  await pass(500);

  expect(server.board.state.objects.size).toBe(0);
  expect(session.undo()).toBeNull();
}, 30_000);

it('ZFL-13: with a gesture that changes nothing should leave nothing to undo', async () => {
  const { session, events } = await openTab(server);

  session.perform({ operations: [] });

  expect(events.stepped).not.toHaveBeenCalled();
  expect(session.undo()).toBeNull();
});
