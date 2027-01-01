import { without } from '../typed-object.ts';
import type { Id, Seq } from '../base.ts';
import type {
  Overruled,
  RejectedResult,
  RejectReason,
  SentTransaction,
  TransactionResult,
} from '../operations.ts';
import type { ValuesBefore } from '../values-before.ts';
import type { OwnText, QueuedTransaction } from './queue.ts';

/** Own text the server did not take over. The person can insert it again. */
export interface KeptText extends OwnText {
  cause: RejectReason | Overruled['cause'] | 'too_late';
  at: number;
}

export interface SettledTransaction {
  transaction: SentTransaction;
  result: TransactionResult;
  /** The last change of each of its texts before it. Missing if nobody has seen that. */
  textsBefore?: ReadonlyMap<string, Seq> | undefined;
  /** Without a value for what is as the person saw it when making the change. */
  valuesBefore: ValuesBefore;
  /** Sent with conditions, so that it has left what others had changed. */
  isLate?: boolean;
}

/** What a call has changed. Everything the person or the storage of the browser needs to know. */
export interface Outcome {
  /** Objects to draw again, including those that are gone. */
  changed: ReadonlySet<Id>;
  /** To remove from the storage and to hand to the history. */
  settled: readonly SettledTransaction[];
  /** To replace in the storage, in the same step as removing the settled ones. */
  requeued: readonly QueuedTransaction[];
  /** One item per object and cause. */
  overruled: readonly Overruled[];
  rejected: readonly RejectedResult[];
  keptTexts: readonly KeptText[];
  /** Changes this call has received, but nobody may see before the given time of the server. */
  held: { readonly until: string; readonly ids: ReadonlySet<Id> } | null;
}

/** What several calls in a row have changed, to be dealt with once. */
export function joinOutcomes(parts: readonly Outcome[]): Outcome {
  return {
    changed: new Set(parts.flatMap(({ changed }) => [...changed])),
    settled: parts.flatMap(({ settled }) => settled),
    requeued: parts.flatMap(({ requeued }) => requeued),
    overruled: mergeOverruled(parts.flatMap(({ overruled }) => overruled)),
    rejected: parts.flatMap(({ rejected }) => rejected),
    keptTexts: parts.flatMap(({ keptTexts }) => keptTexts),
    held: parts.findLast(({ held }) => held !== null)?.held ?? null,
  };
}

/** Joins what several transactions report about the same object. */
export function mergeOverruled(parts: readonly Overruled[]): Overruled[] {
  const merged = new Map<string, Overruled>();
  for (const part of parts) {
    const key = [part.object, part.cause, part.field].join('/');
    const known = merged.get(key);
    merged.set(key, known === undefined ? part : joined(known, part));
  }
  return [...merged.values()];
}

function joined(a: Overruled, b: Overruled): Overruled {
  const whole = without(a, 'props');
  // Without a list the whole object is meant.
  if (a.props === undefined || b.props === undefined) return whole;
  return { ...whole, props: [...new Set([...a.props, ...b.props])] };
}
