import { randomUUID } from 'node:crypto';
import { limits, type Transaction, type TransactionResult } from '@zukumi/model';
import { beforeEach, expect, it } from 'vitest';
import type { Submission } from './apply-submissions.ts';
import { WriteQueue } from './write-queue.ts';

const actor = randomUUID();
let queue: WriteQueue;

beforeEach(() => {
  queue = new WriteQueue();
});

function transactions(count: number): Transaction[] {
  return Array.from({ length: count }, () => ({ id: randomUUID(), operations: [] }));
}

function accepted({ id }: Pick<Transaction, 'id'>): TransactionResult {
  return { transaction: id, status: 'accepted', seq: 1, overruled: [], previous: {} };
}

function idsOf(step: readonly Submission[]): string[][] {
  return step.map((submission) => submission.transactions.map(({ id }) => id));
}

function advanceAll(step: readonly Submission[]): void {
  queue.advance({ results: step.map((part) => part.transactions.map(accepted)), chains: [] });
}

it('with several submissions waiting should write them together', async () => {
  const [first, second] = [transactions(2), transactions(1)];
  const answers = Promise.all([queue.add(actor, first), queue.add(actor, second)]);

  const step = queue.nextStep();
  advanceAll(step);

  expect(idsOf(step)).toEqual([first.map(({ id }) => id), second.map(({ id }) => id)]);
  expect(await answers).toEqual([first.map(accepted), second.map(accepted)]);
  expect(queue.isEmpty).toBe(true);
});

it('B8: with a step that ran out of time should continue where it stopped', async () => {
  const work = transactions(3);
  const answer = queue.add(actor, work);
  const chain = new Map([['a', 7]]);
  queue.nextStep();
  queue.advance({ results: [work.slice(0, 1).map(accepted)], chains: [chain] });

  const step = queue.nextStep();

  expect(idsOf(step)).toEqual([work.slice(1).map(({ id }) => id)]);
  expect(step[0]?.chain).toBe(chain);
  advanceAll(step);
  expect(await answer).toEqual(work.map(accepted));
});

it('B8: with more transactions than fit into a step should leave the rest for the next', () => {
  void queue.add(actor, transactions(limits.transactionsPerMessage - 100));
  void queue.add(actor, transactions(limits.transactionsPerMessage));

  const step = queue.nextStep();

  expect(step.map((part) => part.transactions.length)).toEqual([
    limits.transactionsPerMessage - 100,
    100,
  ]);
});

it('with something arriving during a step should not mix it into the answer', async () => {
  const [first, late] = [transactions(1), transactions(1)];
  const answer = queue.add(actor, first);
  const step = queue.nextStep();
  void queue.add(actor, late);

  advanceAll(step);

  expect(await answer).toEqual(first.map(accepted));
  expect(idsOf(queue.nextStep())).toEqual([late.map(({ id }) => id)]);
});

it('ZUS-05 AK1: with content the database refuses should find the one transaction', async () => {
  const work = transactions(3);
  const answer = queue.add(actor, work);
  const refusedAlready = queue.refuse(queue.nextStep());
  advanceAll(queue.nextStep());

  const refused = queue.refuse(queue.nextStep());

  advanceAll(queue.nextStep());
  expect(refusedAlready).toBeNull();
  expect(refused).toBe(work[1]?.id);
  expect((await answer).map(({ status }) => status)).toEqual(['accepted', 'rejected', 'accepted']);
});

it('with the refused transaction found should write together again', () => {
  void queue.add(actor, transactions(2));
  queue.refuse(queue.nextStep());
  queue.refuse(queue.nextStep());
  advanceAll(queue.nextStep());
  void queue.add(actor, transactions(5));

  const step = queue.nextStep();

  expect(step.map((part) => part.transactions.length)).toEqual([5]);
});

it('with a failure of the database should end only what was in the step', async () => {
  const failed = queue.add(actor, transactions(1));
  const step = queue.nextStep();
  void queue.add(actor, transactions(2));

  queue.abandon(step, new Error('Not available'));

  await expect(failed).rejects.toThrow('Not available');
  expect(queue.nextStep().map((part) => part.transactions.length)).toEqual([2]);
});

it('with an empty submission should answer it without results', async () => {
  const answer = queue.add(actor, []);

  advanceAll(queue.nextStep());

  expect(await answer).toEqual([]);
});
