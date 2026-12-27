import { expect, it } from 'vitest';
import { type Entry, type EntryOperation, type Operation } from '../operations.ts';
import { entry, epoch, noteObject, testId, transaction } from '../test-support/factories.ts';
import { createBoardClient, type BoardClient } from './index.ts';

const note = testId(1);
const added = testId(2);
const own = testId(0x101);
const reveal = testId(0x201);
const shownAt = '2026-12-23T10:00:01.000Z';
const time = Date.parse(shownAt);

function clientWith(...entries: Entry[]): BoardClient {
  const client = createBoardClient({ now: () => 0 });
  client.load({ epoch, seq: 10, objects: [noteObject(note)] }, []);
  if (entries.length > 0) client.receive({ type: 'entries', entries });
  return client;
}

function savedX(x: number): EntryOperation {
  return { op: 'set', object: note, props: { x }, previous: 1 };
}

function revealed(...operations: EntryOperation[]): Entry {
  return { ...entry(11, reveal, ...operations), shownAt };
}

it('WRK-06 AK3: with an entry to be shown later should keep showing the state before', () => {
  const client = clientWith();
  const create: EntryOperation = { op: 'create', object: noteObject(added) };

  const outcome = client.receive({ type: 'entries', entries: [revealed(savedX(7), create)] });

  expect(client.get(note)?.props.x).toBe(0);
  expect(client.get(added)).toBeUndefined();
  expect(client.stand.seq).toBe(11);
  expect(outcome.changed.size).toBe(0);
  expect(outcome.held).toEqual({ until: shownAt, ids: new Set([note, added]) });
});

it('WRK-06 AK3: with the time reached should show everything at once', () => {
  const create: EntryOperation = { op: 'create', object: noteObject(added) };
  const client = clientWith(revealed(savedX(7), create));

  const outcome = client.release(time);

  expect(client.get(note)?.props.x).toBe(7);
  expect(client.get(added)).toBeDefined();
  expect(outcome.changed).toEqual(new Set([note, added]));
});

it('WRK-06 AK3: with the time not reached should show nothing yet', () => {
  const client = clientWith(revealed(savedX(7)));

  const outcome = client.release(time - 1);

  expect(client.get(note)?.props.x).toBe(0);
  expect(outcome.changed.size).toBe(0);
});

it('with other changes meanwhile should show them without waiting', () => {
  const client = clientWith(revealed(savedX(7)));
  const later = entry(12, testId(0x202), { op: 'create', object: noteObject(added) });

  const outcome = client.receive({ type: 'entries', entries: [later] });

  expect(client.get(added)).toBeDefined();
  expect(outcome).toMatchObject({ changed: new Set([added]), held: null });
});

it('with an own change meanwhile should show it on top of what was held back', () => {
  const client = clientWith(revealed(savedX(7)));
  const change: Operation = { op: 'set', object: note, props: { y: 3 } };
  client.submit(transaction(own, change), [], true);

  client.release(time);

  expect(client.get(note)?.props).toMatchObject({ x: 7, y: 3 });
});

it('with a catch-up should show what was held back, because the server has waited', () => {
  const client = clientWith(revealed(savedX(7)));

  const outcome = client.receive({
    type: 'catch_up',
    stand: { epoch, seq: 11 },
    objects: [],
    deleted: [],
  });

  expect(client.get(note)?.props.x).toBe(7);
  expect(outcome.changed).toEqual(new Set([note]));
});
