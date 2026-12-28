import { expect, it } from 'vitest';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from './protocol.ts';
import { createSimulation, type BoardSimulation, type SimulatedConnection } from './testing.ts';
import {
  alice,
  bob,
  createNote,
  idSource,
  noteObject,
  person,
  testId,
  transaction,
} from './test-support/factories.ts';

const note = testId(1);
const first = testId(0x101);
const presence = { pointer: { x: 1, y: 2 }, selection: [], writing: null, moving: null };

function simulation(): BoardSimulation {
  return createSimulation({ now: () => 0, newId: idSource() });
}

function received(connection: SimulatedConnection): ServerMessage[] {
  const messages: ServerMessage[] = [];
  for (
    let next = connection.deliverToBrowser();
    next !== null;
    next = connection.deliverToBrowser()
  ) {
    messages.push(next);
  }
  return messages;
}

/** A message no type describes, as only a broken or foreign browser sends it. */
function unknownMessage(): ClientMessage {
  const hello = {
    type: 'hello' as const,
    protocol: PROTOCOL_VERSION,
    stand: { epoch: '', seq: 0 },
  };
  return Object.assign(hello, { type: 'open_text' });
}

function greet(
  board: BoardSimulation,
  connection: SimulatedConnection,
  { protocol = PROTOCOL_VERSION, seq = 0 } = {},
): ServerMessage[] {
  const { epoch } = board.state;
  connection.send({ type: 'hello', protocol, stand: { epoch, seq } });
  connection.deliverToServer();
  return received(connection);
}

function typesOf(messages: readonly ServerMessage[]): string[] {
  return messages.map(({ type }) => type);
}

function save(connection: SimulatedConnection): void {
  connection.send({ type: 'transactions', transactions: [transaction(first, createNote(note))] });
  connection.deliverToServer();
}

it('with a greeting should answer with welcome and catch-up', () => {
  const board = simulation();

  const messages = greet(board, board.connect(0, person()));

  expect(messages.slice(0, 2)).toMatchObject([
    { type: 'welcome', right: 'edit', serverTime: '1970-01-01T00:00:00.000Z' },
    { type: 'catch_up', objects: [], deleted: [] },
  ]);
});

it('with an unknown protocol version should say goodbye', () => {
  const board = simulation();
  const connection = board.connect(0, person());

  const messages = greet(board, connection, { protocol: 99 });

  expect(messages).toMatchObject([{ type: 'bye', reason: 'protocol_unsupported' }]);
  expect(connection.isOpen).toBe(false);
});

it('with a stand ahead of the board should ask for a reload', () => {
  const board = simulation();

  const messages = greet(board, board.connect(0, person()), { seq: 5 });

  expect(typesOf(messages)).toEqual(['welcome', 'reload']);
});

it('with a saved change should send entries before results', () => {
  const board = simulation();
  const connection = board.connect(0, person());
  greet(board, connection);

  save(connection);

  expect(typesOf(received(connection))).toEqual(['entries', 'results']);
});

it('with another instance should pass on the change when it synchronises', () => {
  const board = simulation();
  const [author, reader] = [board.connect(0, person()), board.connect(1, person({ account: bob }))];
  greet(board, author);
  greet(board, reader);
  save(author);
  received(reader);

  board.synchronise(1);

  expect(received(reader)).toMatchObject([
    { type: 'entries', entries: [{ seq: 1, transaction: first }] },
  ]);
});

it('ZUS-04 AK3: with a repeated transaction should give the first answer again', () => {
  const board = simulation();
  const connection = board.connect(0, person());
  greet(board, connection);
  save(connection);
  const answer = received(connection).at(-1);

  save(connection);

  expect(received(connection)).toEqual([answer]);
  expect(board.entries).toHaveLength(1);
});

it('with a right taken away should end the connection', () => {
  const board = simulation();
  const connection = board.connect(0, person());
  greet(board, connection);

  board.changeRight(alice, 'none');

  expect(received(connection)).toMatchObject([{ type: 'bye', reason: 'no_access' }]);
});

it('with a lowered right should tell only the person concerned', () => {
  const board = simulation();
  const [own, foreign] = [board.connect(0, person()), board.connect(0, person({ account: bob }))];
  greet(board, own);
  greet(board, foreign);
  received(own);

  board.changeRight(alice, 'view');

  expect(received(own)).toEqual([{ type: 'access', right: 'view' }]);
  expect(received(foreign)).toEqual([]);
});

it('with presence should send everyone the same message, also about their own connection', () => {
  const board = simulation();
  const connection = board.connect(0, person());

  const greeting = greet(board, connection);
  connection.send({ type: 'presence', presence });
  connection.deliverToServer();

  const own = { connection: connection.id, account: alice };
  expect(greeting).toMatchObject([
    { type: 'welcome', people: [own] },
    { type: 'catch_up' },
    { type: 'presence', joined: [own] },
  ]);
  expect(received(connection)).toMatchObject([
    { type: 'presence', changed: [{ connection: connection.id, presence }] },
  ]);
});

it('with a connection that has never been greeted should not count it as present', () => {
  const board = simulation();
  const silent = board.connect(0, person({ account: bob }));
  const connection = board.connect(0, person());

  const [welcome] = greet(board, connection);
  silent.close();

  expect(welcome).toMatchObject({ people: [{ connection: connection.id }] });
  expect(received(connection)).toEqual([]);
});

it('with people coming, pointing and leaving should tell the others', () => {
  const board = simulation();
  const [here, coming] = [board.connect(0, person()), board.connect(1, person({ account: bob }))];
  greet(board, here);

  greet(board, coming);
  coming.send({ type: 'presence', presence });
  coming.deliverToServer();
  coming.close();

  expect(received(here)).toMatchObject([
    { type: 'presence', joined: [{ connection: coming.id, account: bob }] },
    { type: 'presence', changed: [{ connection: coming.id, presence }] },
    { type: 'presence', left: [coming.id] },
  ]);
});

it('with a new epoch should ask every browser for a reload', () => {
  const board = simulation();
  const connection = board.connect(0, person());
  greet(board, connection);
  const before = board.state;

  board.startNewEpoch();

  expect(received(connection)).toEqual([{ type: 'reload' }]);
  expect(board.document().epoch).not.toBe(before.epoch);
  expect(board.document().seq).toBeGreaterThan(before.seq + 999_999);
});

it('with an invalid message should say goodbye', () => {
  const board = simulation();
  const connection = board.connect(0, person());

  connection.send(unknownMessage());
  connection.deliverToServer();

  expect(received(connection)).toMatchObject([{ type: 'bye', reason: 'invalid_message' }]);
});

it('with a closed connection should lose what is on the way', () => {
  const board = simulation();
  const connection = board.connect(0, person());
  greet(board, connection);
  save(connection);
  connection.send({ type: 'presence', presence });

  connection.close();
  connection.close();
  connection.send({ type: 'presence', presence });

  expect(connection.deliverToServer()).toBe(false);
  expect(connection.deliverToBrowser()).toBeNull();
});

it('with an instance that does not exist should throw', () => {
  expect(() => simulation().connect(2, person())).toThrow(RangeError);
});

it('with a change of the server should tell everybody and answer nobody', () => {
  const board = simulation();
  const connection = board.connect(0, person());
  greet(board, connection);
  const { id, kind, props, texts } = noteObject(note);
  if (kind !== 'note') throw new Error('It is a note');
  const object = { id, kind, props, texts };

  const saved = board.change(0, [{ op: 'put', object }]);

  expect(received(connection)).toEqual([{ type: 'entries', entries: [saved] }]);
  expect(board.document().objects).toMatchObject([{ id: note, createdSeq: 1 }]);
});

it('with a rule against a change should answer with its reason', () => {
  const board = createSimulation({
    now: () => 0,
    newId: idSource(),
    rules: (actor) => (actor === alice ? [() => 'locked_by_round'] : []),
  });
  const connection = board.connect(0, person());
  greet(board, connection);

  save(connection);

  expect(received(connection)).toMatchObject([
    { type: 'results', results: [{ status: 'rejected', reason: 'locked_by_round' }] },
  ]);
});
