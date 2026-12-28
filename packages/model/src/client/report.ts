import type { Id } from '../base.ts';
import type { BoardObject } from '../objects.ts';
import type {
  Overruled,
  RejectedResult,
  SentTransaction,
  TransactionResult,
} from '../operations.ts';
import { isSameValue } from '../values.ts';
import type { Waiting } from './batch.ts';
import type { KeptText, Outcome, SettledTransaction } from './outcome.ts';

/** What a call collects while it runs. The outcome is made from it at the end. */
export interface Report {
  readonly changed: Set<Id>;
  /** What own transactions name. Mostly it looks the same once the server has confirmed them. */
  readonly touched: Set<Id>;
  readonly settled: SettledTransaction[];
  readonly requeued: Set<Waiting>;
  readonly overruled: Overruled[];
  readonly rejected: RejectedResult[];
  readonly keptTexts: KeptText[];
  held: Outcome['held'];
}

/** Objects the transaction wanted to delete, but someone else was faster or it was refused. */
export function deletionsWithoutEffect(
  { operations }: SentTransaction,
  result: TransactionResult,
): Id[] {
  const deleted = operations.flatMap(({ op, object }) => (op === 'delete' ? [object] : []));
  if (result.status === 'rejected') return deleted;
  const overruled = new Set(
    result.overruled.flatMap(({ object, props, field }) =>
      props === undefined && field === undefined ? [object] : [],
    ),
  );
  return deleted.filter((id) => overruled.has(id));
}

export function newReport(changed: Iterable<Id> = []): Report {
  return {
    changed: new Set(changed),
    touched: new Set(),
    settled: [],
    requeued: new Set(),
    overruled: [],
    rejected: [],
    keptTexts: [],
    held: null,
  };
}

export function touch(report: Report, { operations }: SentTransaction): void {
  for (const { object } of operations) report.touched.add(object);
}

/** Whether two versions differ at most in the numbers of their changes. */
export function looksSame(
  before: BoardObject | undefined,
  after: BoardObject | undefined,
): boolean {
  const numbers = { createdSeq: 0, changedSeqs: {} };
  return before === undefined || after === undefined
    ? before === after
    : isSameValue({ ...before, ...numbers }, { ...after, ...numbers });
}
