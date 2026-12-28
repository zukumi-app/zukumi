import { applyTransaction, type AppliedTransaction, type ServerContext } from '../apply.ts';
import { limits } from '../limits.ts';
import type { BoardObject } from '../objects.ts';
import type { SentOperation, Transaction } from '../operations.ts';
import { yjsTextMerger } from '../text/index.ts';
import { alice, boardState, testId } from './factories.ts';

type Accepted = Extract<AppliedTransaction, { entry: unknown }>;

export function applyTo(
  objects: readonly BoardObject[],
  operations: SentOperation[],
  { onlyIf, ...context }: Partial<ServerContext> & Pick<Transaction, 'onlyIf'> = {},
): AppliedTransaction {
  const transaction = { id: testId(0x7000), operations, ...(onlyIf !== undefined && { onlyIf }) };
  return applyTransaction(boardState(objects), transaction, {
    right: 'edit',
    actor: alice,
    text: yjsTextMerger,
    deleted: new Map(),
    chain: new Map(),
    rules: [],
    media: new Set(),
    accounts: new Set(),
    removedTexts: new Map(),
    objectLimit: limits.objectsPerBoard,
    ...context,
  });
}

export function acceptedBy(...arguments_: Parameters<typeof applyTo>): Accepted {
  const applied = applyTo(...arguments_);
  if (!('entry' in applied))
    throw new Error(`The transaction was rejected: ${applied.result.reason}`);
  return applied;
}
