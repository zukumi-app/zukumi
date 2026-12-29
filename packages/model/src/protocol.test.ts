import { expect, it } from 'vitest';
import { limits } from './limits.ts';
import { clientMessageSchema, serverMessageSchema, type ClientMessage } from './protocol.ts';
import { createNote, epoch, noteObject, testId, transaction } from './test-support/factories.ts';

const note = testId(1);
const presence = { pointer: null, selection: [], writing: null, moving: null };

function transactions(...operations: unknown[]): unknown {
  return { type: 'transactions', transactions: [{ id: testId(9), operations }] };
}

it.each<[string, ClientMessage]>([
  ['a greeting', { type: 'hello', protocol: 1, stand: { epoch, seq: 0 } }],
  [
    'transactions',
    { type: 'transactions', transactions: [transaction(testId(9), createNote(note))] },
  ],
  [
    'a change made during a round without names',
    {
      type: 'transactions',
      transactions: [{ ...transaction(testId(9), createNote(note)), unnamedBy: testId(8) }],
    },
  ],
  ['presence', { type: 'presence', presence }],
  ['a laser pointer', { type: 'presence', presence: { ...presence, laser: true } }],
])('with %s from a browser should accept the message unchanged', (_, message) => {
  expect(clientMessageSchema.parse(message)).toEqual(message);
});

it('ZUS-02: with a pointer and a drag beyond the board should take the edge instead of refusing them', () => {
  const far = { objects: [note], dx: 1e300, dy: -1e300 };
  const message = {
    type: 'presence',
    presence: { ...presence, pointer: { x: -1e300, y: 3 }, moving: far },
  };

  expect(clientMessageSchema.parse(message)).toMatchObject({
    presence: {
      pointer: { x: -10_000_000, y: 3 },
      moving: { dx: 10_000_000, dy: -10_000_000 },
    },
  });
});

it.each([
  ['an unknown type', { type: 'open_text' }],
  ['an id in capital letters', transactions({ op: 'delete', object: testId(0xabc).toUpperCase() })],
  ['an unknown operation', transactions({ op: 'convert', object: note })],
  ['an unknown key in an operation', transactions({ op: 'delete', object: note, force: true })],
  ['a switched off condition', transactions({ op: 'delete', object: note, onlyIfBlank: false })],
  ['a list as properties', transactions({ op: 'set', object: note, props: [1] })],
  [
    'a condition that is no number',
    transactions({ op: 'set', object: note, props: { x: 1 }, ifUnchangedSince: { x: 'a' } }),
  ],
  ['a negative number', transactions({ op: 'delete', object: note, ifUnchangedSince: -1 })],
  [
    'too many moving objects',
    {
      type: 'presence',
      presence: {
        ...presence,
        moving: {
          objects: Array.from({ length: limits.presenceObjects + 1 }, () => note),
          dx: 0,
          dy: 0,
        },
      },
    },
  ],
])('with %s from a browser should refuse the message', (_, message) => {
  expect(clientMessageSchema.safeParse(message).success).toBe(false);
});

it.each([
  [limits.transactionsPerMessage, true],
  [limits.transactionsPerMessage + 1, false],
])('with %d transactions in one message should answer %s', (length, expected) => {
  const change = transaction(testId(9), createNote(note));
  const message = { type: 'transactions', transactions: Array.from({ length }, () => change) };

  expect(clientMessageSchema.safeParse(message).success).toBe(expected);
});

it.each([
  [limits.presenceObjects, true],
  [limits.presenceObjects + 1, false],
])('with %d selected objects should answer %s', (length, expected) => {
  const selection = Array.from({ length }, () => note);
  const message = { type: 'presence', presence: { ...presence, selection } };

  expect(clientMessageSchema.safeParse(message).success).toBe(expected);
});

it('ZUS-05 AK1: with invalid properties should leave the decision to the transaction', () => {
  const message = transactions({ op: 'create', object: note, kind: 'poster', props: { a: 1 } });

  expect(clientMessageSchema.safeParse(message).success).toBe(true);
});

it('with unknown properties of a newer version should keep them while reading', () => {
  const object = noteObject(note);
  const newer = { ...object, props: { ...object.props, rotation: 90 }, group: note };
  const message = { type: 'catch_up', stand: { epoch, seq: 1 }, objects: [newer], deleted: [] };

  expect(serverMessageSchema.parse(message)).toEqual(message);
});

it('with an object whose properties belong to another kind should refuse the message', () => {
  const object = { ...noteObject(note), kind: 'shape' };
  const message = { type: 'catch_up', stand: { epoch, seq: 1 }, objects: [object], deleted: [] };

  expect(serverMessageSchema.safeParse(message).success).toBe(false);
});
