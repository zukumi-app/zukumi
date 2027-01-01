import { limits } from '@zukumi/model';
import { beforeEach, expect, it, vi } from 'vitest';
import type { OpenSocket, SocketEvents } from './live-connection';
import { jonas, newId, noteProps, openTab, pass, TestServer } from './test-support';
import { createNote } from './test-support/session-steps';

let server: TestServer;

beforeEach(() => {
  vi.useFakeTimers();
  server = new TestServer();
  return () => {
    vi.useRealTimers();
  };
});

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

it('WRK-04 AK15: with a note without a name still waiting should not name it to the others before it is there', async () => {
  const first = await openTab(server);
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  const known = createNote(first.session);
  await pass();
  server.disconnect();
  first.session.setIncognito({ unnamedBy: newId() });
  const note = createNote(first.session);
  first.session.setIncognito(null);
  first.session.showPresence({
    selection: [known, note],
    writing: note,
    moving: { objects: [note], dx: 1, dy: 0 },
  });
  await pass();
  second.events.stateChanged.mockClear();

  server.isReachable = true;
  first.session.reconnect();
  second.session.reconnect();
  await pass();
  first.session.showPresence({ pointer: { x: 1, y: 0 } });
  await pass();

  const told = second.events.stateChanged.mock.calls.flatMap(([{ people }]) => people);
  expect(told.at(-1)?.presence.selection).toEqual([known]);
  expect(JSON.stringify(told)).not.toContain(note);
  expect(second.session.view.get(note)).toBeDefined();
});

it('WRK-04 AK15: with something from a round without names added only after it should not name it to the others before it is there', async () => {
  const first = await openTab(server);
  const second = await openTab(server, { person: jonas, instance: 1 });
  await pass();
  server.disconnect();
  const object = newId();
  first.session.perform({
    operations: [{ op: 'create', object, kind: 'note', props: noteProps() }],
    unnamedBy: newId(),
  });
  first.session.showPresence({ selection: [object] });
  await pass();
  second.events.stateChanged.mockClear();

  server.isReachable = true;
  first.session.reconnect();
  second.session.reconnect();
  await pass();

  const told = second.events.stateChanged.mock.calls.flatMap(([{ people }]) => people);
  expect(told.length).toBeGreaterThan(0);
  expect(JSON.stringify(told)).not.toContain(object);
  expect(second.session.view.get(object)).toBeDefined();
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
  const say = (message: unknown) => {
    sockets[0]?.received(JSON.stringify(message));
  };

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
