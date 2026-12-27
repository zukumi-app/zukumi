import { expect, it } from 'vitest';
import { kinds } from '../kinds/index.ts';
import { limits } from '../limits.ts';
import { type BoardDocument, type BoardObject } from '../objects.ts';
import {
  type AcceptedResult,
  type EntryOperation,
  type Operation,
  type Overruled,
  type Transaction,
  type TransactionResult,
} from '../operations.ts';
import {
  createNote,
  entry,
  epoch,
  idSource,
  noteObject,
  richText,
  testId,
  transaction,
} from '../test-support/factories.ts';
import { createBoardClient, type BoardClient } from './index.ts';
import { joinParts, needsDecision, type OwnText, type QueuedTransaction } from './queue.ts';

const note = testId(1);
const other = testId(2);
const [first, second, third] = [testId(0x101), testId(0x102), testId(0x103)];
const foreign = testId(0x201);

function board(objects: BoardObject[] = [noteObject(note)], seq = 10): BoardDocument {
  return { epoch, seq, objects };
}

function clientWith(document = board(), now = 0): BoardClient {
  const client = createBoardClient({ now: () => now });
  client.load(document, []);
  return client;
}

function setX(x: number, object = note): Extract<Operation, { op: 'set' }> {
  return { op: 'set', object, props: { x } };
}

/** The same change in an entry. The note was created with the number 1. */
function savedX(x: number, previous = 1): EntryOperation {
  return { ...setX(x), previous };
}

function text(update: string, object = note): Operation {
  return { op: 'text', object, field: 'text', generation: object, update };
}

function ownText(content: string, object = note): OwnText {
  return { object, field: 'text', content: richText(content) };
}

function accepted(
  id: string,
  seq: number,
  overruled: Overruled[] = [],
  previous: Record<string, number> = { [note]: 1 },
): AcceptedResult {
  return { transaction: id, status: 'accepted', seq, overruled, previous };
}

function rejected(id: string): TransactionResult {
  return { transaction: id, status: 'rejected', reason: 'invalid' };
}

function receiveResults(client: BoardClient, ...results: TransactionResult[]) {
  return client.receive({ type: 'results', results });
}

function xOf(client: BoardClient): number | undefined {
  return client.get(note)?.props.x;
}

it('with a loaded document should show its objects', () => {
  const client = createBoardClient({ now: () => 0 });

  const outcome = client.load(board([noteObject(note), noteObject(other)]), []);

  expect(client.size).toBe(2);
  expect([...client.ids()]).toEqual([note, other]);
  expect(client.stand).toEqual({ epoch, seq: 10 });
  expect(outcome.changed).toEqual(new Set([note, other]));
});

it('with another document should name the objects that are gone as changed', () => {
  const client = clientWith();

  const outcome = client.load(board([noteObject(other)]), []);

  expect(client.get(note)).toBeUndefined();
  expect(outcome.changed).toEqual(new Set([note, other]));
});

it('with an own change should show it before any answer', () => {
  const client = clientWith();

  const { queued, outcome } = client.submit(transaction(first, setX(5)), [], true);

  expect(xOf(client)).toBe(5);
  expect(outcome.changed).toEqual(new Set([note]));
  expect(queued).toEqual({
    transaction: transaction(first, setX(5)),
    base: { epoch, seq: 10 },
    createdAt: 0,
    texts: [],
    conditional: false,
    own: {},
  });
});

it('Q-02: with an own change confirmed as it was should name nothing to draw again', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(5)), [], true);

  const confirmed = client.receive({ type: 'entries', entries: [entry(11, first, savedX(5))] });
  const settled = receiveResults(client, accepted(first, 11));

  expect([confirmed.changed.size, settled.changed.size]).toEqual([0, 0]);
  expect(client.get(note)?.changedSeqs).toMatchObject({ x: 11 });
});

it('Q-02: with an own change refused should name the object to draw again', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(5)), [], true);

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.changed).toEqual(new Set([note]));
});

it('ZUS-01 AK2: with the value somebody else has saved already on the board should still name the object', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(5)), [], true);

  const outcome = client.receive({ type: 'entries', entries: [entry(11, foreign, savedX(5))] });

  expect(outcome.changed).toEqual(new Set([note]));
});

it('with stored changes should show and send them again after loading', () => {
  const client = clientWith();
  const { queued } = client.submit(transaction(first, setX(5)), [], true);
  const reloaded = createBoardClient({ now: () => 0 });

  reloaded.load(board(), [queued]);

  expect(xOf(reloaded)).toBe(5);
  expect(reloaded.nextBatch()).toEqual([
    transaction(first, { op: 'set', object: note, props: { x: 5 }, ifUnchangedSince: { x: 10 } }),
  ]);
});

it('ZUS-01 AK3: with a later value of someone else should show it once the own entry is there', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(5)), [], true);

  client.receive({
    type: 'entries',
    entries: [entry(11, first, savedX(5)), entry(12, foreign, savedX(7))],
  });

  expect(xOf(client)).toBe(7);
  expect(client.pending).toHaveLength(1);
});

it('with an earlier value of someone else should keep showing the own change', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(5)), [], true);

  client.receive({ type: 'entries', entries: [entry(11, foreign, savedX(7))] });

  expect(xOf(client)).toBe(5);
});

it('ZUS-05 AK4: with the result should report the transaction as settled', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(5)), [], true);
  client.receive({ type: 'entries', entries: [entry(11, first, savedX(5))] });

  const outcome = receiveResults(client, accepted(first, 11));

  expect(outcome.settled).toEqual([
    { transaction: transaction(first, setX(5)), result: accepted(first, 11) },
  ]);
  expect(client.pending).toEqual([]);
});

it('ZUS-05 AK1: with a rejected change should take back only this one', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(5)), [], true);
  client.submit(transaction(second, { op: 'set', object: note, props: { y: 6 } }), [], true);

  const outcome = receiveResults(client, rejected(first));

  expect(client.get(note)?.props).toMatchObject({ x: 0, y: 6 });
  expect(outcome.rejected).toEqual([rejected(first)]);
});

it('with a result nobody waits for should change nothing', () => {
  const outcome = receiveResults(clientWith(), accepted(foreign, 5));

  expect(outcome.settled).toEqual([]);
  expect(outcome.changed.size).toBe(0);
});

it('with a result before its entry should throw', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(5)), [], true);

  expect(() => receiveResults(client, accepted(first, 11))).toThrow('before its entry');
});

it('with missing entries should throw and change nothing', () => {
  const client = clientWith();
  const entries = [entry(11, foreign, savedX(7)), entry(13, foreign)];

  expect(() => client.receive({ type: 'entries', entries })).toThrow('missing');
  expect(client.stand.seq).toBe(10);
  expect(xOf(client)).toBe(0);
});

it('with entries it already knows should ignore them', () => {
  const client = clientWith();

  client.receive({ type: 'entries', entries: [entry(9, foreign, savedX(7))] });

  expect(xOf(client)).toBe(0);
});

it('with a catch-up should take over changed and deleted objects', () => {
  const client = clientWith(board([noteObject(note), noteObject(other)]));

  const outcome = client.receive({
    type: 'catch_up',
    stand: { epoch, seq: 20 },
    objects: [noteObject(note, { x: 9 })],
    deleted: [other, testId(3)],
  });

  expect(xOf(client)).toBe(9);
  expect(client.get(other)).toBeUndefined();
  expect(client.stand.seq).toBe(20);
  expect(outcome.changed).toEqual(new Set([note, other, testId(3)]));
});

it.each([
  ['a different epoch', { epoch: testId(0xf), seq: 20 }],
  ['an older number', { epoch, seq: 9 }],
])('with a catch-up of %s should throw', (_, stand) => {
  const message = { type: 'catch_up', stand, objects: [], deleted: [] } as const;

  expect(() => clientWith().receive({ ...message, objects: [], deleted: [] })).toThrow(
    'different stand',
  );
});

it('with an own new object should show it without a number', () => {
  const client = clientWith(board([]));

  client.submit(transaction(first, createNote(note, { x: 3 })), [], true);

  expect(client.get(note)).toMatchObject({ props: { x: 3, author: null }, createdSeq: 0 });
});

it('with an invalid own object should show nothing', () => {
  const client = clientWith(board([]));

  client.submit(transaction(first, createNote(note, { scale: 99 })), [], true);

  expect(client.get(note)).toBeUndefined();
});

it('with changes to an object that is gone should show nothing', () => {
  const client = clientWith(board([]));

  client.submit(transaction(first, setX(1), text('AAA=')), [ownText('late')], true);

  expect(client.size).toBe(0);
});

it('with an object deleted by someone else and restored should show its last version', () => {
  const client = clientWith(board([noteObject(note, { x: 8 })]));
  client.receive({
    type: 'entries',
    entries: [entry(11, foreign, { op: 'delete', object: note })],
  });

  client.submit(transaction(first, { op: 'restore', object: note }), [], true);

  expect(xOf(client)).toBe(8);
});

it('with an own change, deletion and restoration should show the changed version', () => {
  const client = clientWith();

  client.submit(
    transaction(first, setX(4), { op: 'delete', object: note }, { op: 'restore', object: note }),
    [],
    true,
  );

  expect(xOf(client)).toBe(4);
});

it('OBJ-01 AK4: with own waiting text should add its updates to what has been received', () => {
  const client = clientWith();
  client.submit(transaction(first, text('one')), [ownText('a')], true);

  client.submit(transaction(second, text('two')), [ownText('ab')], true);

  expect(client.get(note)?.texts.text).toMatchObject({
    content: richText('ab'),
    tail: ['one', 'two'],
  });
});

it('with own text for a replaced field should show the new field', () => {
  const object = noteObject(note);
  const replaced = { ...object, texts: { text: { ...object.texts.text, generation: other } } };
  const client = clientWith(board([replaced as BoardObject]));

  client.submit(transaction(first, text('one')), [ownText('old')], true);

  expect(client.get(note)?.texts.text?.content).toEqual(richText(''));
});

it('with nothing to send should return no batch', () => {
  expect(clientWith().nextBatch()).toBeNull();
});

it('with a batch on its way should send further changes without waiting', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(1)), [], true);
  client.nextBatch();

  client.submit(transaction(second, setX(2)), [], true);

  expect(client.nextBatch()).toEqual([transaction(second, setX(2))]);
});

it('ZUS-04 AK4: with a batch on its way should hold back conditional changes', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(1)), [], true);
  client.nextBatch();

  client.submit(transaction(second, setX(2)), [], false);

  expect(client.nextBatch()).toBeNull();
});

it('ZUS-04 AK4: with the own predecessor saved should raise the condition to its number', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(1)), [], true);
  client.nextBatch();
  client.submit(transaction(second, setX(2)), [], false);
  client.receive({ type: 'entries', entries: [entry(11, first, savedX(1))] });

  const outcome = receiveResults(client, accepted(first, 11));

  expect(outcome.requeued).toMatchObject([
    { transaction: { id: second }, own: { [`${note}/x`]: 11 } },
  ]);
  expect(client.nextBatch()).toMatchObject([{ operations: [{ ifUnchangedSince: { x: 11 } }] }]);
});

it('ZUS-04 AK4: with a lost connection should send everything again conditionally', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(1)), [], true);
  client.nextBatch();

  client.connectionLost();

  expect(client.nextBatch()).toMatchObject([
    { id: first, operations: [{ ifUnchangedSince: { x: 10 } }] },
  ]);
});

it('with a condition of its own should not replace it by the base', () => {
  const client = clientWith();

  client.submit(
    transaction(first, { op: 'set', object: note, props: { x: 1 }, ifUnchangedSince: { x: 4 } }),
    [],
    true,
  );

  expect(client.nextBatch()).toMatchObject([{ operations: [{ ifUnchangedSince: { x: 4 } }] }]);
});

const remove: Operation = { op: 'delete', object: note };
const restore: Operation = { op: 'restore', object: note };

it('ZFL-13 AK2: with an own deletion on its way should hold back the restoration', () => {
  const client = clientWith();
  client.submit(transaction(first, remove), [], true);
  client.submit(transaction(second, restore), [], true);
  client.submit(transaction(third, setX(3)), [], true);

  const batches = [client.nextBatch(), client.nextBatch()];

  expect(batches).toEqual([[transaction(first, remove)], null]);
  expect(client.get(note)).toBeDefined();
});

it('ZFL-13 AK2: with the own deletion saved should send the restoration', () => {
  const client = clientWith();
  client.submit(transaction(first, remove), [], true);
  client.submit(transaction(second, restore), [], true);
  client.nextBatch();
  client.receive({ type: 'entries', entries: [entry(11, first, { op: 'delete', object: note })] });

  receiveResults(client, accepted(first, 11, [], {}));

  expect(client.nextBatch()).toEqual([transaction(second, restore)]);
});

it('ZFL-13 AK2: with a deletion someone else was faster with should drop the restoration', () => {
  const client = clientWith();
  client.submit(transaction(first, remove), [], true);
  client.submit(transaction(second, restore), [], true);
  client.submit(transaction(third, restore, setX(3, other)), [], true);
  client.nextBatch();
  client.receive({
    type: 'entries',
    entries: [entry(11, foreign, { op: 'delete', object: note }), entry(12, first)],
  });

  const outcome = receiveResults(
    client,
    accepted(first, 12, [{ object: note, cause: 'deleted' }], {}),
  );

  expect(client.get(note)).toBeUndefined();
  expect(outcome.settled.map((settled) => settled.transaction.id)).toEqual([first, second]);
  expect(outcome.rejected).toEqual([]);
  expect(outcome.requeued.map((each) => each.transaction)).toEqual([
    transaction(third, setX(3, other)),
  ]);
});

it('ZFL-13 AK2: with a refused deletion should keep a later deletion and its restoration', () => {
  const client = clientWith();
  for (const [id, operation] of [
    [first, remove],
    [second, restore],
    [third, remove],
    [testId(0x104), restore],
  ] as const) {
    client.submit(transaction(id, operation), [], true);
  }

  receiveResults(client, rejected(first));

  expect(client.pending.map((each) => each.transaction.id)).toEqual([third, testId(0x104)]);
});

it('with a deletion made online should send it without condition', () => {
  const client = clientWith();

  client.submit(transaction(first, { op: 'delete', object: note }), [], true);

  expect(client.nextBatch()).toEqual([transaction(first, { op: 'delete', object: note })]);
});

it('ZUS-04 AK4: with only own later changes should let a deletion include them', () => {
  const client = clientWith();
  client.submit(transaction(first, setX(1)), [], true);
  client.nextBatch();
  client.submit(transaction(second, { op: 'delete', object: note }), [], false);
  client.receive({ type: 'entries', entries: [entry(11, first, savedX(1))] });

  receiveResults(client, accepted(first, 11));

  expect(client.nextBatch()).toMatchObject([{ operations: [{ ifUnchangedSince: 11 }] }]);
});

it('ZUS-04 AK4: with a later change of someone else should keep the condition of a deletion', () => {
  const client = clientWith();
  client.submit(transaction(first, { op: 'delete', object: note }), [], false);

  client.receive({ type: 'entries', entries: [entry(11, foreign, savedX(7))] });

  expect(client.nextBatch()).toMatchObject([{ operations: [{ ifUnchangedSince: 10 }] }]);
});

const tidy: Operation = { op: 'delete', object: note, onlyIfBlank: true };

it('OBJ-02 AK2: with text from someone else should go on showing an object only deleted if blank', () => {
  const client = clientWith();
  client.submit(transaction(first, tidy), [], true);
  const content = richText('theirs');
  const theirs = { op: 'text', object: note, field: 'text', generation: note } as const;

  client.receive({
    type: 'entries',
    entries: [entry(11, foreign, { ...theirs, update: 'AAA=', content, previous: 1 })],
  });

  expect(client.get(note)?.texts.text?.content).toEqual(content);
});

it('OBJ-02 AK2: with an object that was not blank any more should not bother the person', () => {
  const client = clientWith();
  client.submit(transaction(first, tidy), [], true);
  client.receive({ type: 'entries', entries: [entry(11, first)] });

  const outcome = receiveResults(client, accepted(first, 11, [{ object: note, cause: 'changed' }]));

  expect(outcome.overruled).toEqual([]);
  expect(client.get(note)).toBeDefined();
});

it('OBJ-02 AK2: with a blank object deleted offline should send both conditions', () => {
  const client = clientWith();

  client.submit(transaction(first, tidy), [], false);

  expect(client.nextBatch()).toMatchObject([
    { operations: [{ onlyIfBlank: true, ifUnchangedSince: 10 }] },
  ]);
});

it('with more changes than fit into one message should split them', () => {
  const client = clientWith();
  const operations = Array.from({ length: limits.operationsPerTransaction }, () => setX(1));
  for (const id of [first, second, third]) client.submit(transaction(id, ...operations), [], true);

  const batches = [client.nextBatch(), client.nextBatch()];

  expect(batches.map((batch) => batch?.map(({ id }) => id))).toEqual([[first, second], [third]]);
  expect(JSON.stringify(batches[0]).length).toBeLessThan(limits.messageBytes);
});

function queued(own: Transaction): QueuedTransaction {
  return {
    transaction: own,
    base: { epoch, seq: 10 },
    createdAt: 0,
    texts: [],
    conditional: false,
    own: {},
  };
}

function messageLength(transactions: readonly Transaction[] | null): number {
  return JSON.stringify({ type: 'transactions', transactions }).length;
}

it('ZUS-04 AK3: with large waiting changes should fill messages up to the limit', () => {
  const nextId = idSource();
  const count = 400;
  const moves = Array.from({ length: 50 }, (_, x) => setX(x));
  const client = createBoardClient({ now: () => 0 });
  const waiting = Array.from({ length: count }, () => queued(transaction(nextId(), ...moves)));
  client.load(board(), waiting);

  const batch = client.nextBatch() ?? [];

  expect(batch.length).toBeLessThan(count);
  expect(messageLength(batch)).toBeLessThanOrEqual(limits.messageBytes);
  // One more transaction would not have fitted.
  expect(messageLength([...batch, ...batch.slice(-1)])).toBeGreaterThan(limits.messageBytes);
});

it.each([
  ['exactly full', 0, 3],
  ['one byte too long', 1, 2],
])('ZUS-04 AK3: with a message that would be %s should keep to the limit', (_, extra, sent) => {
  const nextId = idSource();
  const typing = (length: number): Transaction =>
    transaction(nextId(), {
      op: 'text',
      object: note,
      field: 'text',
      generation: note,
      update: 'A'.repeat(length),
    });
  const rest = limits.messageBytes - messageLength([typing(0), typing(0), typing(0)]);
  const share = Math.floor(rest / 3);
  const waiting = [share, share, rest - 2 * share + extra].map((length) => queued(typing(length)));
  const client = createBoardClient({ now: () => 0 });
  client.load(board(), waiting);

  expect(client.nextBatch()).toHaveLength(sent);
});

it('ZUS-04 AK3: with a long queue should send it in allowed portions until nothing is left', () => {
  const nextId = idSource();
  const count = 2 * limits.transactionsPerMessage + 1;
  const client = createBoardClient({ now: () => 0 });
  const waiting = Array.from({ length: count }, (_, x) => queued(transaction(nextId(), setX(x))));
  client.load(board(), waiting);
  const portions: number[] = [];

  for (let batch = client.nextBatch(); batch !== null; batch = client.nextBatch()) {
    portions.push(batch.length);
    const { seq } = client.stand;
    const entries = batch.map(({ id }, index) => entry(seq + 1 + index, id));
    client.receive({ type: 'entries', entries });
    receiveResults(client, ...entries.map((each) => accepted(each.transaction, each.seq)));
  }

  const { transactionsPerMessage } = limits;
  expect(portions).toEqual([transactionsPerMessage, transactionsPerMessage, 1]);
  expect(client.pending).toEqual([]);
});

/** Larger than a message although the number of operations is allowed. */
function oversized(id: string): Transaction {
  const nextId = idSource();
  const shape = { x: 1, y: 1, order: 'V00000', ...kinds.shape.defaults() };
  const operations = Array.from({ length: limits.operationsPerTransaction }, (): Operation => ({
    op: 'create',
    object: nextId(),
    kind: 'shape',
    props: shape,
  }));
  return transaction(id, ...operations, text('AAA='));
}

it('ZUS-05 AK1: with a transaction larger than a message should refuse it and send the others', () => {
  const client = clientWith(board(), 77);
  client.submit(transaction(first, setX(1)), [], true);

  const { outcome } = client.submit(oversized(second), [ownText('kept')], true);
  client.submit(transaction(third, setX(3)), [], true);

  expect(outcome.rejected).toEqual([
    { transaction: second, status: 'rejected', reason: 'limit_reached' },
  ]);
  expect(outcome.settled.map((settled) => settled.transaction.id)).toEqual([second]);
  expect(outcome.keptTexts).toEqual([{ ...ownText('kept'), cause: 'limit_reached', at: 77 }]);
  expect(client.size).toBe(1);
  expect(client.nextBatch()?.map(({ id }) => id)).toEqual([first, third]);
});

it('ZUS-05 AK1: with a refused transaction should keep earlier text of the same field waiting', () => {
  const client = clientWith();
  client.submit(transaction(first, text('one')), [ownText('a')], true);

  client.submit(oversized(second), [ownText('ab')], true);

  expect(client.pending.map(({ transaction: { id }, texts }) => [id, texts])).toEqual([
    [first, [ownText('a')]],
  ]);
});

it('ZUS-05 AK1: with an oversized transaction in the storage should refuse it while loading', () => {
  const client = createBoardClient({ now: () => 0 });

  const outcome = client.load(board(), [
    queued(oversized(first)),
    queued(transaction(second, setX(2))),
  ]);

  expect(outcome.rejected).toMatchObject([{ transaction: first, reason: 'limit_reached' }]);
  expect(client.nextBatch()?.map(({ id }) => id)).toEqual([second]);
});

it('ZUS-04 AK3: with conditions that make a transaction longer should still fit into a message', () => {
  const nextId = idSource();
  const place = -1234.567890123456;
  const operations = Array.from({ length: limits.operationsPerTransaction }, () => ({
    op: 'set' as const,
    object: nextId(),
    props: { x: place, y: place, width: place, height: place },
  }));
  const seq = 1_234_567_890;
  const client = clientWith(board([noteObject(note)], seq));
  const { outcome } = client.submit(transaction(first, ...operations), [], true);

  client.connectionLost();

  expect(messageLength(transactionsOf(first, operations))).toBeLessThan(limits.messageBytes);
  expect(outcome.rejected).toMatchObject([{ reason: 'limit_reached' }]);
  expect(client.nextBatch()).toBeNull();
});

function transactionsOf(id: string, operations: Operation[]): Transaction[] {
  return [{ id, operations }];
}

it('with several overruled changes of one object should report it once', () => {
  const client = clientWith();
  for (const id of [first, second]) client.submit(transaction(id, setX(1)), [], true);
  client.receive({ type: 'entries', entries: [entry(11, first), entry(12, second)] });

  const outcome = receiveResults(
    client,
    accepted(first, 11, [{ object: note, props: ['x'], cause: 'changed' }]),
    accepted(second, 12, [{ object: note, props: ['x', 'y'], cause: 'changed' }]),
  );

  expect(outcome.overruled).toEqual([{ object: note, props: ['x', 'y'], cause: 'changed' }]);
});

it('with a whole object overruled as well should report the whole object', () => {
  const client = clientWith();
  for (const id of [first, second]) client.submit(transaction(id, setX(1)), [], true);
  client.receive({ type: 'entries', entries: [entry(11, first), entry(12, second)] });

  const outcome = receiveResults(
    client,
    accepted(first, 11, [{ object: note, props: ['x'], cause: 'changed' }]),
    accepted(second, 12, [{ object: note, cause: 'changed' }]),
  );

  expect(outcome.overruled).toEqual([{ object: note, cause: 'changed' }]);
});

it('with a rejected text should keep the newest own text and drop what builds on it', () => {
  const client = clientWith(board(), 77);
  client.submit(transaction(first, text('one')), [ownText('a')], true);
  client.nextBatch();
  client.submit(transaction(second, text('two')), [ownText('ab')], true);
  client.submit(transaction(third, text('three'), setX(4)), [ownText('abc')], true);

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.keptTexts).toEqual([{ ...ownText('abc'), cause: 'invalid', at: 77 }]);
  expect(outcome.settled.map(({ transaction: { id } }) => id)).toEqual([first, second]);
  expect(outcome.rejected).toEqual([rejected(first)]);
  expect(outcome.requeued).toMatchObject([
    { transaction: { id: third, operations: [setX(4)] }, texts: [] },
  ]);
  expect(client.get(note)).toMatchObject({
    props: { x: 4 },
    texts: { text: { content: richText('') } },
  });
});

it('ZUS-05 AK2: with a typing mistake corrected before the refusal should keep only the corrected text', () => {
  const client = clientWith(board(), 77);
  const basis = 'first paragraph';
  client.submit(transaction(first, text('one')), [{ ...ownText('Helo'), basis }], true);
  client.submit(transaction(second, text('two')), [{ ...ownText('Hello'), basis }], true);

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.keptTexts).toEqual([{ ...ownText('Hello'), basis, cause: 'invalid', at: 77 }]);
});

it('ZUS-05 AK2: with the text replaced by someone else between two own changes should keep both', () => {
  const client = clientWith();
  const before = { ...ownText('My idea'), basis: 'first paragraph' };
  const after = { ...ownText('Their text, my answer'), basis: 'second paragraph' };
  client.submit(transaction(first, text('one')), [before], true);
  client.submit(transaction(second, text('two')), [after], true);

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.keptTexts).toMatchObject([before, after]);
});

it('ZUS-05 AK2: with different text from two closed tabs should keep both after a refusal', () => {
  const basis = 'first paragraph';
  const mine = {
    ...queued(transaction(first, text('one'))),
    texts: [{ ...ownText('Tea'), basis }],
  };
  const later = {
    ...queued(transaction(second, text('two'))),
    texts: [{ ...ownText('Coffee'), basis }],
  };
  const client = createBoardClient({ now: () => 0 });
  client.load(board(), joinParts([[mine], [later]]).flat());
  client.nextBatch();

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.keptTexts.map(({ content }) => content)).toEqual([
    richText('Tea'),
    richText('Coffee'),
  ]);
});

it('ZUS-05 AK2: with a mistake corrected in the only closed tab should keep only the corrected text', () => {
  const basis = 'first paragraph';
  const typed = {
    ...queued(transaction(first, text('one'))),
    texts: [{ ...ownText('Helo'), basis }],
  };
  const corrected = {
    ...queued(transaction(second, text('two'))),
    texts: [{ ...ownText('Hello'), basis }],
  };
  const client = createBoardClient({ now: () => 0 });
  client.load(board(), joinParts([[typed, corrected], []]).flat());
  client.nextBatch();

  const outcome = receiveResults(client, rejected(first));

  expect(outcome.keptTexts.map(({ content }) => content)).toEqual([richText('Hello')]);
});

it('with everything deleted before the refusal should keep nothing', () => {
  const client = clientWith();
  const basis = 'first paragraph';
  client.submit(transaction(first, text('one')), [{ ...ownText('Helo'), basis }], true);
  client.submit(transaction(second, text('two')), [{ ...ownText(''), basis }], true);

  expect(receiveResults(client, rejected(first)).keptTexts).toEqual([]);
});

it('with later text already sent should keep the own text only once', () => {
  const client = clientWith();
  client.submit(transaction(first, text('one')), [ownText('a')], true);
  client.submit(transaction(second, text('two')), [ownText('ab')], true);
  client.nextBatch();

  const outcomes = [
    receiveResults(client, rejected(first)),
    receiveResults(client, rejected(second)),
  ];

  expect(outcomes.map(({ keptTexts }) => keptTexts.length)).toEqual([1, 0]);
  expect(outcomes[0]?.requeued).toMatchObject([{ transaction: { id: second }, texts: [] }]);
});

it('with both results in one message should give up the later text only once', () => {
  const client = clientWith();
  client.submit(transaction(first, text('one')), [ownText('a')], true);
  client.submit(transaction(second, text('two')), [ownText('ab')], true);

  const outcome = receiveResults(client, rejected(first), rejected(second));

  expect(outcome.settled).toHaveLength(2);
  expect(outcome.keptTexts).toHaveLength(1);
});

it('with a rejected text should leave text in other objects waiting', () => {
  const client = clientWith(board([noteObject(note), noteObject(other)]));
  client.submit(transaction(first, text('one')), [ownText('a')], true);
  client.submit(transaction(second, text('two', other)), [ownText('b', other)], true);

  receiveResults(client, rejected(first));

  expect(client.get(other)?.texts.text?.content).toEqual(richText('b'));
});

it('with a rejected text that is empty should keep nothing', () => {
  const client = clientWith();
  client.submit(transaction(first, text('one')), [ownText('')], true);

  expect(receiveResults(client, rejected(first)).keptTexts).toEqual([]);
});

const day = 24 * 60 * 60 * 1000;

it.each<[string, number, string, boolean]>([
  ['seven days old', 7 * day, epoch, false],
  ['older than seven days', 7 * day + 1, epoch, true],
  ['from a different epoch', 0, testId(0xf), true],
])(
  'ZUS-04 AK3: with a waiting change %s should answer whether the person decides',
  (_, now, current, expected) => {
    const queued: QueuedTransaction = {
      transaction: transaction(first, setX(1)),
      base: { epoch, seq: 10 },
      createdAt: 0,
      texts: [],
      conditional: false,
      own: {},
    };

    expect(needsDecision(queued, current, now)).toBe(expected);
  },
);
