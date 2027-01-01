import { expect, it } from 'vitest';
import { z } from 'zod';
import type { SentTransaction } from '../src/operations.ts';
import { seenIn, withoutSeen, withSeen } from '../src/seen.ts';
import type { ServerMessage } from '../src/protocol.ts';
import { testId } from '../src/test-support/factories.ts';
import { recordedProtocol } from './protocol.ts';

/** Version 0.2.0 speaks this protocol without knowing what the person saw. */
const released = recordedProtocol(6);

function readByReleased(name: string, message: unknown): boolean {
  // The recording holds what the library itself has written.
  const schema = z.custom<z.core.JSONSchema.JSONSchema>().parse(released.schemas[name]);
  return z.fromJSONSchema(schema).safeParse(message).success;
}

const restoring: SentTransaction = {
  id: testId(1),
  operations: [
    { op: 'restore', object: testId(2), ifUnchangedSince: 4 },
    { op: 'set', object: testId(3), props: { x: 1 }, ifUnchangedSince: { x: 4 } },
  ],
};
const column = `columns/${testId(4)}`;
const widening: SentTransaction = {
  id: testId(6),
  operations: [
    {
      ...{ op: 'set', object: testId(3), props: { [column]: { rank: 'V00000', width: 300 } } },
      basis: { [column]: { rank: 'V00000', width: 90 } },
    },
  ],
};
/** Takes the creation of an object back. */
const undoing: SentTransaction = {
  id: testId(9),
  operations: [
    { op: 'delete', object: testId(2), ifUnchangedSince: 4, unlessDiscussed: true },
    { op: 'set', object: testId(3), props: { x: 1 } },
  ],
};

it.each([
  ['a restoration', restoring],
  ['a wider column', widening],
  ['a creation taken back', undoing],
])(
  'ZUS-04 AK2: with %s waiting should keep beside it what the released version refuses',
  (_, change) => {
    const { id, operations } = change;
    const stored = operations.map(withoutSeen);
    const seen = operations.map(seenIn);

    expect(
      readByReleased('client transactions', {
        type: 'transactions',
        transactions: [{ id, operations: stored }],
      }),
    ).toBe(true);
    expect(stored.map((operation, index) => withSeen(operation, seen[index] ?? {}))).toEqual(
      operations,
    );
  },
);

it('ZUS-06 AK1: with a tab of the released version should be welcomed as before', () => {
  const welcome: ServerMessage = {
    type: 'welcome',
    protocol: 6,
    connection: testId(5),
    right: 'edit',
    serverTime: '2026-12-30T08:00:00.000Z',
    people: [],
    knowsSeen: true,
  };

  expect(readByReleased('server welcome', welcome)).toBe(true);
  expect(readByReleased('server welcome', { ...welcome, right: 'everything' })).toBe(false);
});
