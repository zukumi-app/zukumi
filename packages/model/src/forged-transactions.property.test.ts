import * as fc from 'fast-check';
import { expect, it, vi } from 'vitest';
import type { Id } from './base.ts';
import type { Operation, Transaction, TransactionResult } from './operations.ts';
import { PROTOCOL_VERSION } from './protocol.ts';
import { createSimulation, type BoardSimulation } from './testing.ts';
import {
  createNote,
  idSource,
  person,
  richText,
  testId,
  transaction,
} from './test-support/factories.ts';
import { emptyTextField } from './rich-text.ts';
import { textUpdateFrom } from './text/index.ts';

vi.setConfig({ testTimeout: 60_000 });

const seed = 20_261_223;
const present = testId(1);
const deleted = testId(2);
const unknown = testId(3);
const forgedId = testId(0xf0);

const honestOperation = fc.oneof(
  fc
    .record({ object: fc.constantFrom(present, deleted, unknown), x: fc.nat(1_000) })
    .map(({ object, x }): Operation => ({ op: 'set', object, props: { x } })),
  fc.constantFrom(present, deleted, unknown).map((object): Operation => ({
    op: 'text',
    object,
    field: 'text',
    generation: object,
    update: textUpdateFrom(richText('honest'), emptyTextField(object)),
  })),
  fc.nat(20).map((number): Operation => createNote(testId(0x50 + number))),
);

const anyObject = fc.constantFrom(present, deleted, unknown);
const foreignName = fc.oneof(
  fc.constantFrom('a\0b', '\ud800', 'constructor', 'author', 'width\0', 'x'.repeat(100_000)),
  fc.string({ unit: 'binary', minLength: 1 }).map((name) => `?${name}`),
);
const forgedOperation = fc.oneof(
  fc
    .record({ object: anyObject, name: foreignName })
    .map(({ object, name }): Operation => ({ op: 'set', object, props: { x: 1, [name]: 1 } })),
  fc.record({ object: anyObject, name: foreignName }).map(({ object, name }): Operation => ({
    op: 'set',
    object,
    props: { x: 1 },
    ifUnchangedSince: { [name]: 1 },
  })),
  fc.record({ object: anyObject, field: foreignName }).map(({ object, field }): Operation => ({
    op: 'text',
    object,
    field,
    generation: object,
    update: 'AAA=',
  })),
  foreignName.map((order): Operation => ({
    op: 'set',
    object: present,
    props: { order: `?${order}` },
  })),
  foreignName.map((update): Operation => ({
    op: 'text',
    object: present,
    field: 'text',
    generation: present,
    update,
  })),
);

const message = fc.record({
  honest: fc.array(honestOperation, { maxLength: 6 }),
  before: fc.array(honestOperation, { maxLength: 2 }),
  forged: forgedOperation,
  place: fc.nat(6),
});

/** One message to a board with one note present and one deleted. */
function save(transactions: Transaction[]): {
  board: BoardSimulation;
  results: TransactionResult[];
} {
  const board = createSimulation({ now: () => 0, newId: idSource() });
  const connection = board.connect(0, person());
  connection.send({
    type: 'hello',
    protocol: PROTOCOL_VERSION,
    stand: { epoch: board.state.epoch, seq: 0 },
  });
  const setUp = transaction(testId(0xf1), createNote(present), createNote(deleted), {
    op: 'delete',
    object: deleted,
  });
  connection.send({ type: 'transactions', transactions: [setUp] });
  connection.send({ type: 'transactions', transactions });
  while (connection.deliverToServer());

  const results: TransactionResult[] = [];
  for (
    let next = connection.deliverToBrowser();
    next !== null;
    next = connection.deliverToBrowser()
  ) {
    if (next.type === 'results') results.push(...next.results);
  }
  return { board, results: results.slice(1) };
}

function resultOf(results: readonly TransactionResult[], id: Id): TransactionResult | undefined {
  return results.find((result) => result.transaction === id);
}

it('ZUS-05 AK1: with a forged transaction should save the others of the message as without it', async () => {
  await fc.assert(
    fc.property(message, ({ honest, before, forged, place }) => {
      const others = honest.map((operation, index) =>
        transaction(testId(0x100 + index), operation),
      );
      const intruder = transaction(forgedId, ...before, forged);

      const withIntruder = save(others.toSpliced(place, 0, intruder));
      const without = save(others);

      expect(resultOf(withIntruder.results, forgedId)?.status).toBe('rejected');
      expect(withIntruder.results.filter((result) => result.transaction !== forgedId)).toEqual(
        without.results,
      );
      expect(withIntruder.board.document()).toEqual(without.board.document());
      expect(withIntruder.board.entries).toEqual(without.board.entries);
    }),
    { seed, numRuns: 500 },
  );
});

it('with a forged transaction should store nothing the database refuses', async () => {
  await fc.assert(
    fc.property(message, ({ honest, before, forged }) => {
      const { board } = save([
        transaction(forgedId, ...before, forged),
        ...honest.map((operation, index) => transaction(testId(0x100 + index), operation)),
      ]);

      const stored = JSON.stringify([board.entries, [...board.results.values()]]);

      // JSON writes both as an escape sequence that PostgreSQL does not accept.
      expect(stored).not.toMatch(/\\u0000|\\ud[89a-f]/);
    }),
    { seed, numRuns: 500 },
  );
});
