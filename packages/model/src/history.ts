import { z } from 'zod';
import { idSchema, seqSchema, type Id, type Seq } from './base.ts';
import type { SettledTransaction } from './client/outcome.ts';
import type { OwnText } from './client/queue.ts';
import { stillOwn, type PlannedOperations } from './history-own.ts';
import type {
  Aside,
  HistoryAction,
  HistoryStep,
  HistoryView,
  TextChange,
  WritingPhase,
} from './history-step.ts';
import { limits } from './limits.ts';
import { textOf } from './object-changes.ts';
import {
  historyOperationSchema,
  type SentTransaction,
  type TransactionResult,
} from './operations.ts';
import type { BoardObject } from './objects.ts';
import type { RichText } from './rich-text.ts';
import {
  repeatingFrom,
  returningTo,
  unsavedSchema,
  withResult,
  type PendingStep,
} from './values-before.ts';
import { isSameValue } from './values.ts';
import { addSavedWrites, deletion, raise, writeKey } from './writes.ts';

export { reverseOperations } from './history-reverse.ts';
export type { Aside, HistoryAction, HistoryStep, TextChange, WritingPhase };

const storedStepSchema = z.object({
  undo: z.array(historyOperationSchema),
  redo: z.array(historyOperationSchema),
  selectBefore: z.array(idSchema),
  selectAfter: z.array(idSchema),
  unsaved: unsavedSchema.exactOptional(),
});
const storedHistorySchema = z.object({
  undo: z.array(storedStepSchema),
  redo: z.array(storedStepSchema),
  own: z.record(z.string(), seqSchema),
  ownDeletions: z.array(idSchema),
});
type StoredHistory = z.infer<typeof storedHistorySchema>;

/** What was on the board before a transaction, as far as it is known. */
type Before = Partial<Pick<SettledTransaction, 'textsBefore' | 'valuesBefore' | 'isLate'>>;

/** Undo and redo of the own changes on one board. A different epoch needs a new history. */
export interface History {
  record: (step: HistoryStep) => void;
  /** Names the transactions that bring the step recorded last to the server. */
  sentAs: (transactions: readonly Id[]) => void;
  /** Takes every settled transaction, also those of undo and redo. */
  settle: (transaction: SentTransaction, result: TransactionResult, before?: Before) => void;
  /** `null` if there is nothing left that is still an own change. */
  undo: (view: HistoryView) => HistoryAction | null;
  redo: (view: HistoryView) => HistoryAction | null;
  /** Drops every step that names one of the objects. */
  forget: (objects: ReadonlySet<Id>) => void;
  /**
   * Without texts: the editor forgets its steps on reloading, and all others can be very large. In each
   * direction only the newest steps that have at most so many operations together.
   */
  serialize: (most?: number) => string;
}

/** A stored history that is damaged or outdated is worth less than a working page: it starts empty. */
export function createHistory(serialized?: string): History {
  const stored = storedHistorySchema.safeParse(parsed(serialized));
  return new BoardHistory(stored.success ? stored.data : undefined);
}

function parsed(serialized: string | undefined): unknown {
  if (serialized === undefined) return undefined;
  try {
    return JSON.parse(serialized);
  } catch {
    return undefined;
  }
}

interface PlannedText {
  readonly object: Id;
  readonly field: string;
  /** What has to be there, or someone else has changed it since. */
  readonly present: RichText;
  readonly wanted: RichText;
}

interface Plan extends PlannedOperations {
  readonly texts: readonly PlannedText[];
}

class BoardHistory implements History {
  readonly #undo: HistoryStep[];
  readonly #redo: HistoryStep[];
  readonly #own: Map<string, Seq>;
  readonly #ownDeletions: Set<Id>;

  constructor(stored: StoredHistory | undefined) {
    this.#undo = stored?.undo ?? [];
    this.#redo = stored?.redo ?? [];
    this.#own = new Map(Object.entries(stored?.own ?? {}));
    this.#ownDeletions = new Set(stored?.ownDeletions);
  }

  record(step: HistoryStep): void {
    this.#redo.length = 0;
    const last = this.#undo.at(-1);
    if (last?.text !== undefined && last.text.phase === step.text?.phase) {
      this.#undo[this.#undo.length - 1] = joined(last, step);
      return;
    }
    this.#undo.push(step);
    if (this.#undo.length > limits.historySteps) this.#undo.shift();
  }

  sentAs(transactions: readonly Id[]): void {
    const step = this.#undo.at(-1);
    if (step === undefined || transactions.length === 0) return;
    const { transactions: earlier = [], compared = [] } = step.unsaved ?? {};
    step.unsaved = { transactions: [...earlier, ...transactions], compared };
  }

  settle(
    transaction: SentTransaction,
    result: TransactionResult,
    { textsBefore, valuesBefore = new Map(), isLate = false }: Before = {},
  ): void {
    const { operations } = transaction;
    for (const step of [...this.#undo, ...this.#redo]) {
      correct(step, { transaction, result, valuesBefore, isLate });
    }
    if (result.status === 'rejected') return;
    addSavedWrites(this.#own, operations, result, textsBefore);
    const untouched = new Set(
      result.overruled
        .filter(({ props, field }) => props === undefined && field === undefined)
        .map(({ object }) => object),
    );
    for (const { op, object } of operations) {
      if (untouched.has(object)) continue;
      if (op === 'delete') {
        this.#ownDeletions.add(object);
        raise(this.#own, writeKey(object, deletion), result.seq);
      }
      if (op === 'restore') this.#ownDeletions.delete(object);
    }
  }

  undo(view: HistoryView): HistoryAction | null {
    return this.#move(this.#undo, this.#redo, view, ({ undo, redo, contents, selectBefore }) => ({
      operations: undo,
      opposite: redo,
      texts: plannedTexts(contents, ({ before, after }) => ({ present: after, wanted: before })),
      select: selectBefore,
      isRepeating: false,
    }));
  }

  redo(view: HistoryView): HistoryAction | null {
    return this.#move(this.#redo, this.#undo, view, ({ undo, redo, contents, selectAfter }) => ({
      operations: redo,
      opposite: undo,
      texts: plannedTexts(contents, ({ before, after }) => ({ present: before, wanted: after })),
      select: selectAfter,
      isRepeating: true,
    }));
  }

  forget(objects: ReadonlySet<Id>): void {
    for (const steps of [this.#undo, this.#redo]) {
      const kept = steps.filter((step) => !namesAny(step, objects));
      steps.splice(0, steps.length, ...kept);
    }
  }

  serialize(most = Infinity): string {
    const undo = newest(this.#undo.flatMap(storedSteps), most);
    const redo = newest(this.#redo.flatMap(storedSteps), most);
    const objects = new Set(
      [...undo, ...redo].flatMap((step) => step.undo.map(({ object }) => object)),
    );
    const history: StoredHistory = {
      undo,
      redo,
      own: Object.fromEntries(
        [...this.#own].filter(([key]) => objects.has(key.slice(0, key.indexOf('/')))),
      ),
      ownDeletions: [...this.#ownDeletions].filter((id) => objects.has(id)),
    };
    return JSON.stringify(history);
  }

  /** Skips steps of which nothing is left, so that one key press always has an effect. */
  #move(
    from: HistoryStep[],
    to: HistoryStep[],
    view: HistoryView,
    pick: (step: HistoryStep) => Plan & { select: Id[] },
  ): HistoryAction | null {
    for (let step = from.pop(); step !== undefined; step = from.pop()) {
      const { select, ...plan } = pick(step);
      if (plan.operations.length === 0 && step.text !== undefined) {
        if (view.get(step.text.object) === undefined) continue;
        to.push(step);
        return { type: 'text', ...step.text };
      }
      const { operations, keptObjects, isOwnText } = stillOwn(plan, view, {
        writes: this.#own,
        deletions: this.#ownDeletions,
      });
      const { texts, keptTexts } = stillPresent(plan.texts, view, isOwnText);
      const { aside } = step;
      const hasEffect = operations.length + texts.length > 0 || aside !== undefined;
      const kept = [...new Set([...keptObjects, ...keptTexts])];
      if (hasEffect) to.push(step);
      if (hasEffect || kept.length > 0) {
        return {
          type: 'operations',
          operations,
          texts,
          select,
          keptObjects: kept,
          ...pendingPart(step, plan.isRepeating),
          ...(aside !== undefined && { aside }),
        };
      }
    }
    return null;
  }
}

function pendingPart({ unsaved }: HistoryStep, isRepeating: boolean): { step?: PendingStep } {
  if (unsaved === undefined || unsaved.transactions.length === 0) return {};
  return { step: { ...unsaved, isRepeating } };
}

/** Somebody else can have changed the board after the person saw it and before the step arrived. */
function correct(
  step: HistoryStep,
  { transaction, result, valuesBefore, isLate = false }: Omit<SettledTransaction, 'textsBefore'>,
): void {
  const { unsaved, text } = step;
  if (unsaved?.transactions.includes(transaction.id) !== true) return;
  const isSaved = result.status === 'accepted';
  if (isSaved) {
    step.redo = repeatingFrom(step, { before: valuesBefore, isLate }, unsaved);
    step.undo = returningTo(step.undo, valuesBefore, unsaved);
  }
  const left = withResult(unsaved, transaction, isSaved);
  // What the person still types belongs to the same step and builds on this.
  if (left.transactions.length > 0 || text !== undefined) step.unsaved = left;
  else delete step.unsaved;
}

function plannedTexts(
  contents: readonly TextChange[] | undefined,
  pick: (change: TextChange) => Pick<PlannedText, 'present' | 'wanted'>,
): PlannedText[] {
  return (contents ?? []).map((change) => ({
    object: change.object,
    field: change.field,
    ...pick(change),
  }));
}

/** Texts that nobody has changed since. Of an object that is gone there is nothing to say. */
function stillPresent(
  planned: readonly PlannedText[],
  view: HistoryView,
  isOwnText: (object: BoardObject, field: string) => boolean,
): { texts: OwnText[]; keptTexts: Id[] } {
  const texts: OwnText[] = [];
  const keptTexts: Id[] = [];
  for (const { object: id, field, present, wanted } of planned) {
    const object = view.get(id);
    if (object === undefined) continue;
    const text = textOf(object, field);
    if (text === undefined) continue;
    const isPresent = isSameValue(text.content, present) && isOwnText(object, field);
    if (isPresent) texts.push({ object: id, field, content: wanted });
    else keptTexts.push(id);
  }
  return { texts, keptTexts };
}

function namesAny(
  { undo, redo, selectBefore, selectAfter, text, contents = [] }: HistoryStep,
  objects: ReadonlySet<Id>,
): boolean {
  const named = [
    ...[...undo, ...redo, ...contents].map(({ object }) => object),
    ...selectBefore,
    ...selectAfter,
  ];
  return named.some((id) => objects.has(id)) || (text !== undefined && objects.has(text.object));
}

function joined(first: HistoryStep, second: HistoryStep): HistoryStep {
  return {
    ...first,
    undo: [...second.undo, ...first.undo],
    redo: [...first.redo, ...second.redo],
    selectAfter: second.selectAfter,
  };
}

/** They come last. None is left out in between, because each one builds on those before. */
function newest(steps: StoredHistory['undo'], most: number): StoredHistory['undo'] {
  let room = most;
  const firstLeftOut = steps.findLastIndex(({ undo, redo }) => {
    room -= undo.length + redo.length;
    return room < 0;
  });
  return steps.slice(firstLeftOut + 1);
}

/** Only steps that outlive the page as a whole. Half of one would bring back labels without texts. */
function storedSteps({
  undo,
  redo,
  selectBefore,
  selectAfter,
  contents,
  unsaved,
  aside,
}: HistoryStep): StoredHistory['undo'] {
  const isWhole = undo.length > 0 && contents === undefined && aside === undefined;
  const isWaiting = unsaved !== undefined && unsaved.transactions.length > 0;
  return isWhole ? [{ undo, redo, selectBefore, selectAfter, ...(isWaiting && { unsaved }) }] : [];
}
