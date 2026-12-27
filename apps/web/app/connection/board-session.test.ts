import { kinds, emptyTextField, limits, plainText, type Id, type Operation } from '@zukumi/model';
import { textUpdateFrom } from '@zukumi/model/text';
import { beforeEach, expect, it, vi } from 'vitest';
import { ServerClock } from '../workshop/server-clock';
import type { BoardSession } from './board-session';
import type { OpenSocket, SocketEvents } from './live-connection';
import {
  jonas,
  MemoryQueue,
  mira,
  newId,
  noteProps,
  openTab,
  pass,
  TestServer,
} from './test-support';

let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

function createNote(session: BoardSession, x = 0): Id {
  const object = newId();
  session.perform({
    operations: [{ op: 'create', object, kind: 'note', props: noteProps({ x }) }],
  });
  return object;
}

function move(session: BoardSession, object: Id, x: number): void {
  session.perform({ operations: [{ op: 'set', object, props: { x } }] });
}

const contentOf = (text: string) => ({
  type: 'doc' as const,
  content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text }] }],
});

function write(session: BoardSession, object: Id, text: string): void {
  const content = contentOf(text);
  const field = session.view.get(object)?.texts.text ?? emptyTextField(object);
  const operation: Operation = {
    op: 'text',
    object,
    field: 'text',
    generation: field.generation,
    update: textUpdateFrom(content, field),
  };
  session.perform({ operations: [operation], texts: [{ object, field: 'text', content }] });
}

const xOf = (session: BoardSession, object: Id) => session.view.get(object)?.props.x;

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
async function moveBoth() {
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

it('OBJ-07: with a picture the server does not have should name it instead of an error', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const [object, media] = [newId(), newId()];
  const box = { x: 3, y: 5, width: 40, height: 20 };
  const props = { ...kinds.image.defaults(), ...box, order: 'V00000', media };

  session.perform({ operations: [{ op: 'create', object, kind: 'image', props }] });
  const isWaiting = session.isWaitingFor(media);
  await pass();

  expect(isWaiting).toBe(true);
  expect(events.pictureMissing).toHaveBeenCalledExactlyOnceWith({ media, object, box });
  expect(events.rejected).not.toHaveBeenCalled();
  expect(session.isWaitingFor(media)).toBe(false);
  expect(session.view.get(object)).toBeUndefined();
});

/** Adds pictures the server does not have, all in one step. */
function addImages(session: BoardSession, media: Id, ...places: number[]): Id[] {
  const size = { y: 5, width: 40, height: 20 };
  const operations = places.map((x) => {
    const props = { ...kinds.image.defaults(), ...size, x, order: 'V00000', media };
    return { op: 'create' as const, object: newId(), kind: 'image' as const, props };
  });
  session.perform({ operations });
  return operations.map(({ object }) => object);
}

it('OBJ-07: with a missing picture deleted again before the answer should not name it', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const media = newId();
  const [object] = addImages(session, media, 1);
  const [copy = ''] = addImages(session, media, 100);
  session.perform({ operations: [{ op: 'delete', object: copy }] });

  await pass();

  expect(events.pictureMissing).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ media, object }),
  );
});

it('OBJ-07: with several missing pictures added in one step should name all of them', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const media = newId();
  const objects = addImages(session, media, 1, 100, 200);

  await pass();

  const named = events.pictureMissing.mock.calls.map(([picture]) => picture);
  expect(named.map(({ object }) => object)).toEqual(objects);
  expect(events.rejected).not.toHaveBeenCalled();
});

it('OBJ-07: with a missing picture moved before the answer should name its last place', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const media = newId();
  const [object = ''] = addImages(session, media, 1);
  session.perform({ operations: [{ op: 'set', object, props: { x: 500 } }] });

  await pass();

  const box = { x: 500, y: 5, width: 40, height: 20 };
  expect(events.pictureMissing).toHaveBeenCalledExactlyOnceWith({ media, object, box });
});

it('ZUS-05 AK2: with text for a note that someone has just deleted should keep it', async () => {
  const queue = new MemoryQueue();
  const first = await openTab(server, { queue });
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const note = createNote(first.session);
  await pass();
  second.session.perform({ operations: [{ op: 'delete', object: note }] });
  // The server has deleted it, the news is still on its way.
  await pass(20);
  expect(first.session.view.get(note)).toBeDefined();

  write(first.session, note, 'Lend a ladder');
  await pass();

  expect(first.session.state.keptTexts).toMatchObject([{ object: note, cause: 'deleted' }]);
  expect(queue.texts.size).toBe(1);
  const [kept] = first.session.state.keptTexts;
  first.session.forgetText(kept?.id ?? '');
  await pass(0);
  expect(queue.texts.size).toBe(0);
});

it('ZUS-05 AK2: with a kept text inserted should put it on the board as a new note', async () => {
  const { session, queue } = await openTab(server);
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const note = createNote(session);
  await pass();
  second.session.perform({ operations: [{ op: 'delete', object: note }] });
  await pass(20);
  write(session, note, 'Lend a ladder');
  await pass();

  await session.insertText(session.state.keptTexts[0]?.id ?? '', { x: 7, y: 8 });
  await pass();

  const [saved] = [...server.board.state.objects.values()];
  expect(saved?.props).toMatchObject({ x: 7, y: 8 });
  expect(plainText(saved?.texts.text?.content ?? { type: 'doc', content: [] })).toBe(
    'Lend a ladder',
  );
  expect(session.state.keptTexts).toEqual([]);
  expect(queue.texts.size).toBe(0);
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

it('ZUS-05 AK2: with the right to edit gone should keep the text instead of inserting it nowhere', async () => {
  const { session, queue } = await openTab(server);
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const note = createNote(session);
  await pass();
  second.session.perform({ operations: [{ op: 'delete', object: note }] });
  await pass(20);
  write(session, note, 'Lend a ladder');
  await pass();
  const [kept] = session.state.keptTexts;
  server.board.changeRight(mira.account, 'view');
  await pass();

  await session.insertText(kept?.id ?? '', { x: 7, y: 8 });
  await pass();

  expect(kept).toBeDefined();
  expect(session.state.keptTexts).toEqual([kept]);
  expect(queue.texts.size).toBe(1);
});

it('ZUS-04 AK3, ZUS-05 AK2: with the right to edit gone while away should offer what was written meanwhile', async () => {
  const { session, queue } = await openTab(server);
  await pass();
  const note = createNote(session);
  await pass();
  server.disconnect();
  write(session, note, 'Lend a ladder');
  await pass(100);
  server.board.changeRight(mira.account, 'view');

  server.isReachable = true;
  await pass(12_000);

  const { keptTexts, status, waitingObjects } = session.state;
  expect(keptTexts).toMatchObject([
    { object: note, field: 'text', content: contentOf('Lend a ladder'), cause: 'forbidden' },
  ]);
  expect({ status, waitingObjects }).toEqual({ status: 'saved', waitingObjects: 0 });
  expect([queue.queued.size, queue.texts.size]).toEqual([0, 1]);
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

it('ZUS-04 AK2: with an earlier change still being stored should store the next one at once', async () => {
  const queue = new MemoryQueue();
  const { session } = await openTab(server, { queue });
  await pass();
  server.disconnect();
  const save = vi.spyOn(queue, 'save').mockReturnValue(new Promise<void>(() => undefined));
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

it('ZUS-02 AK1: with a pointer moved often should send only the last place of each pause', async () => {
  const first = await openTab(server);
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  second.events.stateChanged.mockClear();

  for (let x = 1; x <= 10; x += 1) first.session.showPresence({ pointer: { x, y: 0 } });
  await pass(100);

  expect(second.session.state.people[0]?.presence.pointer).toEqual({ x: 10, y: 0 });
  expect(second.events.stateChanged).toHaveBeenCalledTimes(1);
});

it('ZUS-12 AK1: with the laser pointer in use should tell it only as long as the person draws', async () => {
  const first = await openTab(server);
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const told = () => second.session.state.people[0]?.presence;

  first.session.showPresence({ pointer: { x: 1, y: 0 }, laser: true });
  first.session.showPresence({ writing: null });
  await pass(100);
  const whileDrawing = told();
  first.session.showPresence({ pointer: { x: 2, y: 0 } });
  await pass(100);

  expect(whileDrawing).toMatchObject({ pointer: { x: 1, y: 0 }, laser: true });
  expect(told()).not.toHaveProperty('laser');
});

it('ZUS-02 AK2: with everything selected should name only as many objects as the server accepts', async () => {
  const first = await openTab(server);
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const objects = Array.from({ length: limits.presenceObjects + 1 }, newId);

  first.session.showPresence({ selection: objects, moving: { objects, dx: 1, dy: 0 } });
  await pass();

  const presence = second.session.state.people[0]?.presence;
  expect(presence?.selection).toEqual(objects.slice(0, limits.presenceObjects));
  expect(presence?.moving?.objects).toHaveLength(limits.presenceObjects);
  expect(first.session.state.connection.type).toBe('live');
});

it('with the server telling everyone about everyone should not show the own person', async () => {
  const sockets: SocketEvents[] = [];
  const own = newId();
  const presence = { pointer: null, selection: [], writing: null, moving: null };
  const self = {
    connection: own,
    account: newId(),
    name: 'Mira',
    color: 'ocean',
    label: null,
    presence,
  };
  const openSocket: OpenSocket = (events) => {
    sockets.push(events);
    return { send: () => undefined, close: () => undefined };
  };
  const { session } = await openTab(server, { ports: { openSocket } });
  const say = (message: unknown) => sockets[0]?.received(JSON.stringify(message));

  say({
    type: 'welcome',
    protocol: 1,
    connection: own,
    right: 'edit',
    serverTime: new Date().toISOString(),
    people: [self],
  });
  say({ type: 'presence', joined: [self], changed: [{ connection: own, presence }], left: [] });

  expect(session.state.people).toEqual([]);
});

/** A session whose server says what the test wants. */
async function openTold() {
  const sent: unknown[] = [];
  let say: (message: object) => void = () => undefined;
  const openSocket: OpenSocket = (events) => {
    say = (message) => {
      events.received(JSON.stringify(message));
    };
    return { send: (text) => sent.push(JSON.parse(text)), close: () => undefined };
  };
  const tab = await openTab(server, { ports: { openSocket } });
  return { ...tab, sent, say };
}

it.each([
  ['WRK-03 AK2', 'own_votes', 'own_votes_changed'],
  ['ZUS-11 AK2', 'reports', 'reports_changed'],
  ['NOT-08 AK2', 'reactions', 'reactions_changed'],
  ['ZUS-11', 'withheld', 'withheld_changed'],
])(
  '%s: with news about %s should pass it on and leave the board alone',
  async (_id, area, type) => {
    const { events, say } = await openTold();

    say({ type: 'changed', area });

    expect(events.workshopMessage).toHaveBeenCalledExactlyOnceWith({ type });
    expect(events.boardChanged).not.toHaveBeenCalled();
  },
);

it('BRD-09 AK1: with the settings of the board changed by somebody should say so', async () => {
  const { events, say } = await openTold();

  say({ type: 'changed', area: 'board' });

  expect(events.boardChanged).toHaveBeenCalledOnce();
  expect(events.workshopMessage).not.toHaveBeenCalled();
});

const by = { id: jonas.account, name: 'Jonas', color: 'copper', label: null };
const view = { center: { x: 1, y: 2 }, zoom: 1 };

it.each([
  ['WRK-07 AK3', 'votes given', { type: 'vote_progress', vote: newId(), done: 1, total: 3 }],
  [
    'WRK-05',
    'hidden notes written',
    { type: 'round_progress', round: newId(), notes: [], done: 1, total: 3 },
  ],
  ['ZUS-03', 'a call to a place', { type: 'summoned', by, view }],
  ['WRK-01 AK3', 'a wish to take over', { type: 'moderation_requested', by }],
])('%s: with %s should tell the workshop', async (_id, _case, message) => {
  const { events, say } = await openTold();

  say(message);

  expect(events.workshopMessage).toHaveBeenCalledExactlyOnceWith(message);
});

it('ZUS-08: with something unread should tell the notifications', async () => {
  const { events, say } = await openTold();

  say({ type: 'notified', unread: 2 });

  expect(events.talkMessage).toHaveBeenCalledExactlyOnceWith({ type: 'notified', unread: 2 });
});

it('ZUS-03: with everybody called to a place should send where it is', async () => {
  const { session, sent, say } = await openTold();
  const stand = { epoch: server.board.document().epoch, seq: 0 };
  say({ type: 'catch_up', stand, objects: [], deleted: [] });

  session.summon(view);

  expect(sent.at(-1)).toEqual({ type: 'summon', view });
});

it('WRK-03 AK2: with a new connection should tell the time of the server', async () => {
  const { events } = await openTab(server);

  await pass();

  expect(events.workshopMessage).toHaveBeenCalledWith({
    type: 'connected',
    serverTime: expect.any(String) as string,
  });
});

it('BRD-03 AK2: with everything deleted again should not count as untouched, also after reopening', async () => {
  const server = new TestServer();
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

/** A change by the server itself that everybody sees a second later. */
function announceNote(shownIn: number): Id {
  const object = newId();
  const note = {
    id: object,
    kind: 'note' as const,
    props: {
      ...noteProps(),
      parent: null,
      groups: [],
      locked: false,
      protected: false,
      rotation: 0,
    },
    texts: { text: emptyTextField(object) },
  };
  const shownAt = new Date(Date.now() + shownIn).toISOString();
  server.board.change(
    0,
    [
      {
        op: 'put',
        object: { ...note, props: { ...note.props, fontSizeLimit: null, author: null } },
      },
    ],
    shownAt,
  );
  return object;
}

it('WRK-06 AK3: with a change announced for later should show it at that moment and not before', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const note = announceNote(1_000);

  await pass(999);
  const before = session.view.get(note);
  await pass(1);

  expect(before).toBeUndefined();
  expect(session.view.get(note)).toBeDefined();
  expect(events.changed).toHaveBeenLastCalledWith(new Set([note]));
});

it('WRK-06 AK5: with a reveal should know and tell which notes it has shown', async () => {
  const { session, events } = await openTab(server);
  await pass();
  const earlier = [...session.revealed];
  const note = announceNote(1_000);

  await pass(1_000);

  expect(earlier).toEqual([]);
  expect([...session.revealed]).toEqual([note]);
  expect(events.revealed).toHaveBeenCalledExactlyOnceWith(new Set([note]));
});

it('WRK-06 AK3: with a wrong clock on this device should still show it at the moment of the server', async () => {
  const clock = new ServerClock();
  const { session } = await openTab(server, { ports: { clock } });
  await pass();
  const ahead = 3_600_000;
  clock.reset();
  clock.observe(new Date(Date.now() - ahead).toISOString(), Date.now());

  const note = announceNote(1_000 - ahead);
  await pass(999);
  const before = session.view.get(note);
  await pass(1);

  expect(before).toBeUndefined();
  expect(session.view.get(note)).toBeDefined();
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

it('ZUS-05 AK2: with several kept texts of one note should still offer all of them after a reload', async () => {
  const queue = new MemoryQueue();
  const first = await openTab(server, { queue });
  await pass();
  const object = newId();
  const kept = (text: string) => ({
    object,
    field: 'text',
    content: {
      type: 'doc' as const,
      content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text }] }],
    },
  });
  first.session.keepText(kept('First'), 'limit_reached');
  first.session.keepText(kept('Second'), 'limit_reached');
  first.session.keepText(kept('Second and more'), 'limit_reached');
  await pass();
  first.session.stop();

  const { session } = await openTab(server, { queue });
  await pass();

  expect(session.state.keptTexts.map(({ content }) => plainText(content))).toEqual([
    'First',
    'Second and more',
  ]);
});

it('ZUS-05 AK2: with a text refused should forget the change and keep the text in one step', async () => {
  const queue = new MemoryQueue();
  const save = vi.spyOn(queue, 'save');
  const { session } = await openTab(server, { queue });
  await pass();
  const object = newId();
  session.perform({ operations: [{ op: 'create', object, kind: 'note', props: noteProps() }] });
  await pass();
  const content = {
    type: 'doc' as const,
    content: [
      {
        type: 'paragraph' as const,
        content: [{ type: 'text' as const, text: 'x'.repeat(limits.textCharacters + 1) }],
      },
    ],
  };
  const update = textUpdateFrom(content, emptyTextField(object));

  session.perform({
    operations: [{ op: 'text', object, field: 'text', generation: object, update }],
    texts: [{ object, field: 'text', content }],
  });
  await pass();

  const kept = save.mock.calls.map(([change]) => change).filter(({ keep = [] }) => keep.length > 0);
  expect(kept).toHaveLength(1);
  expect(kept[0]?.remove).toHaveLength(1);
});

it('ZUS-04 AK4: with the overruled changes read should not name them again', async () => {
  const { offline } = await moveBoth();
  await pass(3000);
  const before = offline.session.state.overruled.length;

  offline.session.acknowledgeOverruled();

  expect(before).toBe(1);
  expect(offline.session.state.overruled).toEqual([]);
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
  expect(saved.map(({ texts }) => plainText(texts.text?.content ?? contentOf('')))).toEqual(
    objects.map(() => 'Saw'),
  );
  expect(queue.queued.size).toBe(0);
});

it('ZFL-13: with a gesture that changes nothing should leave nothing to undo', async () => {
  const { session, events } = await openTab(server);

  session.perform({ operations: [] });

  expect(events.stepped).not.toHaveBeenCalled();
  expect(session.undo()).toBeNull();
});

it('ZUG-10 AK4: with the right to edit gone should not save a text undo has brought back', async () => {
  const { session, queue } = await openTab(server);
  await pass();
  const object = createNote(session);
  await pass();
  server.board.changeRight(mira.account, 'view');
  await pass();
  const content = contentOf('Lend a ladder');
  const update = textUpdateFrom(content, emptyTextField(object));

  session.applyText(
    [{ op: 'text', object, field: 'text', generation: object, update }],
    [{ object, field: 'text', content }],
  );

  expect(queue.queued.size).toBe(0);
  expect(plainText(session.view.get(object)?.texts.text?.content ?? contentOf('?'))).toBe('');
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

it('WRK-06 AK3: with the board left before the moment of the reveal should show nothing any more', async () => {
  const { session, events } = await openTab(server);
  await pass();
  announceNote(1_000);
  await pass();

  session.stop();
  await pass(1_000);

  expect(events.revealed).not.toHaveBeenCalled();
});
