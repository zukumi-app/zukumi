import { expect, it } from 'vitest';
import type { BoardObject } from '../objects.ts';
import { emptyTextField } from '../rich-text.ts';
import {
  accepted,
  board,
  clientWith,
  first,
  foreign,
  note,
  other,
  ownText,
  receiveResults,
  rejected,
  savedX,
  second,
  setX,
  text,
  xOf,
} from '../test-support/board-client.ts';
import {
  createNote,
  entry,
  epoch,
  noteObject,
  richText,
  testId,
  transaction,
} from '../test-support/factories.ts';
import { createBoardClient } from './index.ts';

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
    {
      transaction: transaction(first, setX(5)),
      result: accepted(first, 11),
      valuesBefore: new Map([[`${note}/x`, 0]]),
    },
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
])('with a catch-up of %s should throw', (_case, stand) => {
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

  expect(client.get(note)?.texts['text']).toMatchObject({
    content: richText('ab'),
    tail: ['one', 'two'],
  });
});

it('with own text for a replaced field should show the new field', () => {
  const replaced: BoardObject = { ...noteObject(note), texts: { text: emptyTextField(other) } };
  const client = clientWith(board([replaced]));

  client.submit(transaction(first, text('one')), [ownText('old')], true);

  expect(client.get(note)?.texts['text']?.content).toEqual(richText(''));
});
