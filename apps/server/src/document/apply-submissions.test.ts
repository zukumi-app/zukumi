import { randomUUID } from 'node:crypto';
import {
  emptyTextField,
  kinds,
  limits,
  type BoardState,
  type Id,
  type Transaction,
  type TransactionRule,
} from '@zukumi/model';
import { expect, it } from 'vitest';
import { applySubmissions, type Knowledge } from './apply-submissions.ts';

const [aylin, jonas] = [randomUUID(), randomUUID()];
const empty: BoardState = { epoch: randomUUID(), seq: 0, objects: new Map() };

function newCard(object: Id = randomUUID()): Transaction {
  const props = { x: 0, y: 0, order: 'V00000', ...kinds.link_card.defaults() };
  return { id: randomUUID(), operations: [{ op: 'create', object, kind: 'link_card', props }] };
}

function knowledgeWith(...rules: TransactionRule[]): Knowledge {
  return {
    rights: new Map([aylin, jonas].map((person) => [person, 'edit'])),
    saved: new Map(),
    deleted: new Map(),
    rulesFor: () => rules,
    media: new Set(),
    accounts: new Set(),
    removedTexts: new Map([['nothing', emptyTextField(aylin)]]),
    objectLimit: limits.objectsPerBoard,
  };
}

it('ZUS-05 AK1: with a transaction that cannot be applied should refuse it alone and report why', () => {
  const broken = randomUUID();
  const failure = new Error('A mistake of ours');
  const rule: TransactionRule = ({ object }) => {
    if (object === broken) throw failure;
    return null;
  };
  const [before, wrong, after, other] = [newCard(), newCard(broken), newCard(), newCard()];

  const { state, results, failures } = applySubmissions(
    empty,
    [
      { actor: aylin, transactions: [before, wrong, after] },
      { actor: jonas, transactions: [other] },
    ],
    knowledgeWith(rule),
  );

  expect(results).toMatchObject([
    [
      { transaction: before.id, status: 'accepted', seq: 1 },
      { transaction: wrong.id, status: 'rejected', reason: 'invalid' },
      { transaction: after.id, status: 'accepted', seq: 2 },
    ],
    [{ transaction: other.id, status: 'accepted', seq: 3 }],
  ]);
  expect(state.objects.size).toBe(3);
  expect(state.objects.has(broken)).toBe(false);
  expect(failures).toEqual([{ transaction: wrong.id, error: failure }]);
});
