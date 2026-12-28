import { expect, it } from 'vitest';
import type { Operation } from '../operations.ts';
import {
  accepted,
  clientWith,
  first,
  foreign,
  note,
  other,
  receiveResults,
  rejected,
  savedX,
  second,
  setX,
  third,
} from '../test-support/board-client.ts';
import { entry, richText, testId, transaction } from '../test-support/factories.ts';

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

  expect(client.get(note)?.texts['text']?.content).toEqual(content);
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
