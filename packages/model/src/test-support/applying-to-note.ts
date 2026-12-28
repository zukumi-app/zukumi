import { applyTransaction, type AppliedTransaction, type ServerContext } from '../apply.ts';
import { limits } from '../limits.ts';
import type { BoardObject } from '../objects.ts';
import type { Operation, SentOperation } from '../operations.ts';
import { emptyTextField } from '../rich-text.ts';
import { textUpdateFrom, yjsTextMerger } from '../text/index.ts';
import { bob, boardState, richText, testId } from './factories.ts';

export const note = testId(1);
export const other = testId(2);
export const first = testId(0x101);
export const second = testId(0x102);
/** The board state of the factories ends with the number 10. */
export const next = 11;

export function context(overrides: Partial<ServerContext> = {}): ServerContext {
  return {
    right: 'edit',
    actor: bob,
    text: yjsTextMerger,
    deleted: new Map(),
    chain: new Map(),
    rules: [],
    media: new Set(),
    accounts: new Set(),
    removedTexts: new Map(),
    objectLimit: limits.objectsPerBoard,
    ...overrides,
  };
}

export function apply(
  objects: readonly BoardObject[],
  operations: SentOperation[],
  overrides: Partial<ServerContext> = {},
): AppliedTransaction {
  return applyTransaction(boardState(objects), { id: first, operations }, context(overrides));
}

export function accepted(
  outcome: AppliedTransaction,
): Extract<AppliedTransaction, { entry: unknown }> {
  if (!('entry' in outcome)) throw new Error(`Rejected: ${outcome.result.reason}`);
  return outcome;
}

export function typed(
  text: string,
  field = emptyTextField(note),
): Extract<Operation, { op: 'text' }> {
  return {
    op: 'text',
    object: note,
    field: 'text',
    generation: field.generation,
    update: textUpdateFrom(richText(text), field),
  };
}
