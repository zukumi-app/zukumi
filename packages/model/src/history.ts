import { z } from 'zod';
import { idSchema, seqSchema, type Id, type Seq } from './base.ts';
import { type BoardClient } from './client/index.ts';
import { type OwnText } from './client/queue.ts';
import { convertObject } from './convert.ts';
import { limits } from './limits.ts';
import { textOf, withProps } from './object-changes.ts';
import { propsOf, type BoardObject } from './objects.ts';
import {
  historyOperationSchema,
  type HistoryOperation,
  type Operation,
  type Transaction,
  type TransactionResult,
} from './operations.ts';
import { type RichText } from './rich-text.ts';
import { isSameValue } from './values.ts';
import {
  addSavedWrites,
  kindProperty,
  lastChange,
  lastOwnWrite,
  ownUntil,
  propertiesOf,
  restoration,
  writeKey,
  writtenBy,
} from './writes.ts';

const storedStepSchema = z.object({
  undo: z.array(historyOperationSchema),
  redo: z.array(historyOperationSchema),
  selectBefore: z.array(idSchema),
  selectAfter: z.array(idSchema),
});
const storedHistorySchema = z.object({
  undo: z.array(storedStepSchema),
  redo: z.array(storedStepSchema),
  own: z.record(z.string(), seqSchema),
  ownDeletions: z.array(idSchema),
});
type StoredHistory = z.infer<typeof storedHistorySchema>;

/** Characters typed without leaving the field. The editor takes them back itself. */
export interface WritingPhase {
  object: Id;
  field: string;
  phase: Id;
}

/** A text changed in one go instead of being typed, for example by replacing a word everywhere. */
export interface TextChange {
  object: Id;
  field: string;
  before: RichText;
  after: RichText;
}

/** What goes along with a step, but is no part of the document, for example reactions. */
export interface Aside {
  undo(): void;
  redo(): void;
}

/** One gesture. Its operations carry no conditions, the history adds them when they are used. */
export interface HistoryStep {
  undo: HistoryOperation[];
  redo: HistoryOperation[];
  selectBefore: Id[];
  selectAfter: Id[];
  /** Steps of the same phase become one. */
  text?: WritingPhase;
  contents?: TextChange[];
  aside?: Aside;
}

export type HistoryAction =
  | {
      type: 'operations';
      /** Empty if there is nothing to do but to name the objects that stay. */
      operations: HistoryOperation[];
      /** What some texts shall contain. The update for that depends on the text format. */
      texts: OwnText[];
      select: Id[];
      /** Own objects that stay because someone else has worked on them. */
      keptObjects: Id[];
      /** Has to go the same way. */
      aside?: Aside;
    }
  | ({ type: 'text' } & WritingPhase);

type HistoryView = Pick<BoardClient, 'get' | 'pending'>;

/** Undo and redo of the own changes on one board. A different epoch needs a new history. */
export interface History {
  record(step: HistoryStep): void;
  /** Takes every settled transaction, also those of undo and redo. */
  settle(transaction: Transaction, result: TransactionResult): void;
  /** `null` if there is nothing left that is still an own change. */
  undo(view: HistoryView): HistoryAction | null;
  redo(view: HistoryView): HistoryAction | null;
  /** Drops every step that names one of the objects. */
  forget(objects: ReadonlySet<Id>): void;
  /**
   * Without texts: the editor forgets its steps on reloading, and all others can be very large. In each
   * direction only the newest steps that have at most so many operations together.
   */
  serialize(most?: number): string;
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

/**
 * Operations that take a gesture back and repeat it. The view has to show the state before the
 * gesture. Text is left out, except where it comes and goes with its object.
 */
export function reverseOperations(
  operations: readonly Operation[],
  view: Pick<BoardClient, 'get'>,
): Pick<HistoryStep, 'undo' | 'redo'> {
  const undo: HistoryOperation[] = [];
  const redo: HistoryOperation[] = [];
  const created = new Set<Id>();
  /** What converting starts from, if the same gesture has changed the object before. */
  const changed = new Map<Id, BoardObject>();
  for (const operation of operations) {
    const { object: id } = operation;
    if (created.has(id)) continue;
    switch (operation.op) {
      case 'create':
        created.add(id);
        undo.unshift({ op: 'delete', object: id });
        redo.push({ op: 'restore', object: id });
        break;
      case 'restore':
        undo.unshift({ op: 'delete', object: id });
        redo.push({ op: 'restore', object: id });
        break;
      case 'delete':
        undo.unshift({ op: 'restore', object: id });
        redo.push({ op: 'delete', object: id });
        break;
      case 'set': {
        const object = view.get(id);
        if (object === undefined) break;
        const before = Object.keys(operation.props).map((name): [string, unknown] => [
          name,
          valueOf(object, name),
        ]);
        undo.unshift({ op: 'set', object: id, props: Object.fromEntries(before) });
        redo.push({ op: 'set', object: id, props: operation.props });
        changed.set(id, withProps(changed.get(id) ?? object, operation.props));
        break;
      }
      case 'convert': {
        const object = changed.get(id) ?? view.get(id);
        const converted = object && convertObject(object, operation.kind, null);
        if (object === undefined || !converted || converted === object) break;
        // Sets the exact place again, which keeping the centre may miss by a hair.
        undo.unshift({ op: 'convert', object: id, kind: object.kind }, placeOf(object));
        redo.push({ op: 'convert', object: id, kind: operation.kind }, placeOf(converted));
        changed.set(id, converted);
        break;
      }
      case 'text':
        break;
    }
  }
  return { undo, redo };
}

function placeOf({ id, props: { x, y } }: BoardObject): HistoryOperation {
  return { op: 'set', object: id, props: { x, y } };
}

interface PlannedText {
  readonly object: Id;
  readonly field: string;
  /** What has to be there, or someone else has changed it since. */
  readonly present: RichText;
  readonly wanted: RichText;
}

interface Plan {
  readonly operations: readonly HistoryOperation[];
  /** What the other direction of the step does. Its values are the ones to find on the board. */
  readonly opposite: readonly HistoryOperation[];
  readonly texts: readonly PlannedText[];
  /** Redo instead of undo. */
  readonly isRepeating: boolean;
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

  settle({ operations }: Transaction, result: TransactionResult): void {
    if (result.status === 'rejected') return;
    addSavedWrites(this.#own, operations, result);
    const untouched = new Set(
      result.overruled
        .filter(({ props, field }) => props === undefined && field === undefined)
        .map(({ object }) => object),
    );
    for (const { op, object } of operations) {
      if (untouched.has(object)) continue;
      if (op === 'delete') this.#ownDeletions.add(object);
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
    const undo = newest(this.#undo.flatMap(stored), most);
    const redo = newest(this.#redo.flatMap(stored), most);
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
      const { operations, keptObjects } = this.#stillOwn(plan, view);
      const { texts, keptTexts } = stillPresent(plan.texts, view);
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
          ...(aside !== undefined && { aside }),
        };
      }
    }
    return null;
  }

  /** Leaves out what someone else has changed since, and guards the rest against such changes. */
  #stillOwn(
    { operations: planned, opposite, isRepeating }: Plan,
    view: HistoryView,
  ): { operations: HistoryOperation[]; keptObjects: Id[] } {
    const waiting = view.pending.flatMap(({ transaction }) => transaction.operations);
    const waitingWrites = new Set(
      waiting.flatMap((operation) =>
        writtenBy(operation).map((property) => writeKey(operation.object, property)),
      ),
    );
    const deletions = new Set([
      ...this.#ownDeletions,
      ...waiting.filter(({ op }) => op === 'delete').map(({ object }) => object),
    ]);
    const isWaiting = (object: BoardObject, property: string): boolean =>
      waitingWrites.has(writeKey(object.id, property)) || waitingWrites.has(writeKey(object.id));
    const isOwn = (object: BoardObject, property: string): boolean =>
      isWaiting(object, property) ||
      lastChange(object, property) <= this.#lastOwn(object, property);

    const written = writtenProps(opposite);
    const operations: HistoryOperation[] = [];
    const keptObjects: Id[] = [];
    for (const operation of planned) {
      const object = view.get(operation.object);
      if (operation.op === 'restore') {
        if (object === undefined && deletions.has(operation.object)) operations.push(operation);
        continue;
      }
      if (object === undefined) continue;
      if (operation.op === 'set') {
        const props = Object.entries(operation.props).filter(([name, value]) => {
          const current = valueOf(object, name);
          // Another value comes from someone else, even if an own step has brought it back.
          return (
            !isSameValue(current, value) &&
            isSameValue(current, written.get(object.id)?.[name]) &&
            isOwn(object, name)
          );
        });
        if (props.length > 0) operations.push(this.#guardedSet(object, props));
        continue;
      }
      if (operation.op === 'convert') {
        const isStill = object.kind === written.get(object.id)?.[kindProperty];
        if (isStill && object.kind !== operation.kind && isOwn(object, kindProperty)) {
          const ifUnchangedSince = this.#lastOwn(object, kindProperty);
          operations.push({ ...operation, ifUnchangedSince });
        }
        continue;
      }
      // The person has deleted these versions before, no matter who wrote them.
      const known = isRepeating ? this.#lastRestoration(object.id, view) : 0;
      const until = ownUntil(this.#own, object.id, known);
      const isUntouched =
        until !== null &&
        propertiesOf(object).every(
          (property) => lastChange(object, property) <= until || isWaiting(object, property),
        );
      if (isUntouched) {
        operations.push({ op: 'delete', object: object.id, ifUnchangedSince: until });
      } else {
        keptObjects.push(object.id);
      }
    }
    return { operations, keptObjects };
  }

  /**
   * The number of the own write is the condition. While that write has no result the number is too
   * low, and the board client raises it once the result is there.
   */
  #guardedSet(object: BoardObject, props: [string, unknown][]): HistoryOperation {
    return {
      op: 'set',
      object: object.id,
      props: Object.fromEntries(props),
      ifUnchangedSince: Object.fromEntries(
        props.map(([name]) => [name, this.#lastOwn(object, name)]),
      ),
    };
  }

  /** While the restoration has no result, what the person saw when asking for it. */
  #lastRestoration(id: Id, view: HistoryView): Seq {
    const waiting = view.pending.findLast(({ transaction }) =>
      transaction.operations.some(({ op, object }) => op === 'restore' && object === id),
    );
    return waiting?.base.seq ?? this.#own.get(writeKey(id, restoration)) ?? 0;
  }

  #lastOwn(object: BoardObject, property: string): Seq {
    return lastOwnWrite(this.#own, object.id, property);
  }
}

function plannedTexts(
  contents: readonly TextChange[] = [],
  pick: (change: TextChange) => Pick<PlannedText, 'present' | 'wanted'>,
): PlannedText[] {
  return contents.map((change) => ({
    object: change.object,
    field: change.field,
    ...pick(change),
  }));
}

/** Texts that nobody has changed since. Of an object that is gone there is nothing to say. */
function stillPresent(
  planned: readonly PlannedText[],
  view: HistoryView,
): { texts: OwnText[]; keptTexts: Id[] } {
  const texts: OwnText[] = [];
  const keptTexts: Id[] = [];
  for (const { object: id, field, present, wanted } of planned) {
    const object = view.get(id);
    const text = object && textOf(object, field);
    if (text === undefined) continue;
    if (isSameValue(text.content, present)) texts.push({ object: id, field, content: wanted });
    else keptTexts.push(id);
  }
  return { texts, keptTexts };
}

/** Last value the operations give each property and the kind, by object. */
function writtenProps(
  operations: readonly HistoryOperation[],
): ReadonlyMap<Id, Record<string, unknown>> {
  const written = new Map<Id, Record<string, unknown>>();
  for (const operation of operations) {
    if (operation.op !== 'set' && operation.op !== 'convert') continue;
    const values = operation.op === 'set' ? operation.props : { [kindProperty]: operation.kind };
    written.set(operation.object, { ...written.get(operation.object), ...values });
  }
  return written;
}

/** An entry of a collection that has never been there is as good as removed. */
function valueOf(object: BoardObject, name: string): unknown {
  return propsOf(object)[name] ?? null;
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
function stored({
  undo,
  redo,
  selectBefore,
  selectAfter,
  contents,
  aside,
}: HistoryStep): StoredHistory['undo'] {
  const isWhole = undo.length > 0 && contents === undefined && aside === undefined;
  return isWhole ? [{ undo, redo, selectBefore, selectAfter }] : [];
}
