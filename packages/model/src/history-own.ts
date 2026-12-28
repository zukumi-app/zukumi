import type { Id, Seq } from './base.ts';
import { valueOf, type HistoryView } from './history-step.ts';
import { isEntry } from './kinds/index.ts';
import type { BoardObject } from './objects.ts';
import type { HistoryOperation } from './operations.ts';
import { keepReferred, targetsOf } from './references.ts';
import { isSameValue } from './values.ts';
import {
  kindProperty,
  lastChange,
  lastChangeOf,
  lastOwnWrite,
  ownUntil,
  propertiesOf,
  restoration,
  textProperty,
  textsWithin,
  writeKey,
  writtenBy,
  type WritableOwnWrites,
} from './writes.ts';

export interface PlannedOperations {
  readonly operations: readonly HistoryOperation[];
  /** What the other direction of the step does. Its values are the ones to find on the board. */
  readonly opposite: readonly HistoryOperation[];
  /** Redo instead of undo. */
  readonly isRepeating: boolean;
}

/** What the person has done themselves, as far as it is saved. */
export interface OwnChanges {
  /** Takes note of what was there of an entry when the person brought it back. */
  readonly writes: WritableOwnWrites;
  readonly deletions: ReadonlySet<Id>;
}

interface Situation {
  readonly view: HistoryView;
  readonly writes: WritableOwnWrites;
  /** Own writes without a result. */
  readonly waitingWrites: ReadonlySet<string>;
  /** Own deletions, with and without a result. */
  readonly deletions: ReadonlySet<Id>;
  readonly written: ReadonlyMap<Id, Record<string, unknown>>;
  readonly isRepeating: boolean;
  readonly restorations: ReadonlyMap<Id, Seq>;
}

/** What the step does as a whole. Its parts depend on each other. */
interface Effects {
  /** Everything it was to delete. */
  readonly deleting: ReadonlySet<Id>;
  /** What of it really goes, with the number up to which there are only own changes. */
  readonly gone: ReadonlyMap<Id, Seq>;
  /** Properties that get another value. */
  readonly setting: ReadonlySet<string>;
}

/** Stands for what was there of an entry when the person brought it back. */
const returned = 'returned:';

type OperationOf<Op extends HistoryOperation['op']> = Extract<HistoryOperation, { op: Op }>;

/** Leaves out what someone else has changed since, and guards the rest against such changes. */
export function stillOwn(
  plan: PlannedOperations,
  view: HistoryView,
  own: OwnChanges,
): {
  operations: HistoryOperation[];
  keptObjects: Id[];
  isOwnText: (object: BoardObject, field: string) => boolean;
} {
  const situation = situationOf(plan, view, own);
  const effects = effectsOf(plan.operations, situation);
  const operations: HistoryOperation[] = [];
  const keptObjects: Id[] = [];
  for (const operation of plan.operations) {
    const object = view.get(operation.object);
    if (operation.op === 'restore') {
      const isOwnDeletion = situation.deletions.has(operation.object);
      if (object === undefined && isOwnDeletion) operations.push(operation);
      continue;
    }
    if (object === undefined) continue;
    const guarded = guardedOperation(operation, object, { situation, effects });
    if (guarded !== null) operations.push(guarded);
    else if (operation.op === 'delete') keptObjects.push(object.id);
  }
  return {
    operations,
    keptObjects,
    isOwnText: (object, field) => isOwn(object, textProperty(field), situation),
  };
}

function situationOf(
  { opposite, isRepeating }: PlannedOperations,
  view: HistoryView,
  { writes, deletions }: OwnChanges,
): Situation {
  const waiting = view.pending.flatMap(({ transaction }) => transaction.operations);
  const waitingWrites = new Set(
    waiting.flatMap((operation) =>
      writtenBy(operation).map((property) => writeKey(operation.object, property)),
    ),
  );
  const waitingDeletions = waiting.filter(({ op }) => op === 'delete').map(({ object }) => object);
  return {
    view,
    writes,
    waitingWrites,
    deletions: new Set([...deletions, ...waitingDeletions]),
    written: writtenProps(opposite),
    isRepeating,
    restorations: waitingRestorations(view),
  };
}

function effectsOf(planned: readonly HistoryOperation[], situation: Situation): Effects {
  const { view } = situation;
  const deleting = new Set<Id>();
  const gone = new Map<Id, Seq>();
  const setting = new Set<string>();
  for (const operation of planned) {
    const object = view.get(operation.object);
    if (object === undefined) continue;
    if (operation.op === 'set') {
      const applied = Object.entries(operation.props).filter((each) =>
        applies(object, each, situation),
      );
      for (const [name] of applied) setting.add(writeKey(object.id, name));
    }
    if (operation.op !== 'delete') continue;
    deleting.add(object.id);
    const until = untouchedUntil(object, situation);
    if (until !== null) gone.set(object.id, until);
  }
  if (gone.size > 0) {
    keepReferred(gone, view, ({ id }, property) => !setting.has(writeKey(id, property)));
  }
  return { deleting, gone, setting };
}

/** `null` if nothing of it is still an own change. */
function guardedOperation(
  operation: OperationOf<'set' | 'convert' | 'delete'>,
  object: BoardObject,
  { situation, effects }: { readonly situation: Situation; readonly effects: Effects },
): HistoryOperation | null {
  switch (operation.op) {
    case 'set':
      return guardedSet(operation, object, { situation, effects });
    case 'convert':
      return guardedConversion(operation, object, situation);
    case 'delete':
      return guardedDeletion(object, effects);
  }
}

/** Whether the property still has the value the person gave it, and nothing of others would go. */
function applies(
  object: BoardObject,
  [name, value]: readonly [string, unknown],
  situation: Situation,
): boolean {
  const current = valueOf(object, name);
  // Another value comes from someone else, even if an own step has brought it back.
  return (
    !isSameValue(current, value) &&
    isSameValue(current, situation.written.get(object.id)?.[name]) &&
    isOwn(object, name, situation) &&
    (value !== null || hasOnlyKnownTexts(object, name, situation))
  );
}

function hasOnlyKnownTexts(object: BoardObject, entry: string, situation: Situation): boolean {
  return textConditions(object, entry, situation).every(
    ([text, since]) => isWaiting(object, text, situation) || lastChange(object, text) <= since,
  );
}

/** Until when the texts within an entry are own ones, or were there when it was last removed. */
function textConditions(
  object: BoardObject,
  entry: string,
  { writes }: Pick<Situation, 'writes'>,
): [string, Seq][] {
  const since = writes.get(writeKey(object.id, returned + entry)) ?? 0;
  return textsWithin(entry, Object.keys(object.texts)).map((field) => {
    const text = textProperty(field);
    return [text, Math.max(since, lastOwnWrite(writes, object.id, text))];
  });
}

/**
 * The number of the own write is the condition. While that write has no result the number is too
 * low, and the board client raises it once the result is there.
 */
function guardedSet(
  operation: OperationOf<'set'>,
  object: BoardObject,
  { situation, effects }: { readonly situation: Situation; readonly effects: Effects },
): HistoryOperation | null {
  const { writes } = situation;
  const { deleting, gone, setting } = effects;
  const targets = targetsOf(object);
  const props = Object.entries(operation.props).filter(([name]) => {
    const target = targets.get(name) ?? '';
    // What was to be deleted stays, so nothing has to let go of it.
    const isHeld = deleting.has(target) && !gone.has(target);
    return setting.has(writeKey(object.id, name)) && !isHeld;
  });
  if (props.length === 0) return null;
  for (const [name, value] of props) {
    if (!isEntry(name) || value === null || valueOf(object, name) !== null) continue;
    // What the person has seen of the object at most.
    writes.set(writeKey(object.id, returned + name), lastChangeOf(object));
  }
  return {
    op: 'set',
    object: object.id,
    props: Object.fromEntries(props),
    ifUnchangedSince: Object.fromEntries(
      props.flatMap(([name, value]) => [
        [name, lastOwnWrite(writes, object.id, name)],
        ...(value === null ? textConditions(object, name, situation) : []),
      ]),
    ),
  };
}

function guardedConversion(
  operation: OperationOf<'convert'>,
  object: BoardObject,
  situation: Situation,
): HistoryOperation | null {
  const isStill = object.kind === situation.written.get(object.id)?.[kindProperty];
  if (!isStill || object.kind === operation.kind) return null;
  if (!isOwn(object, kindProperty, situation)) return null;
  const ifUnchangedSince = lastOwnWrite(situation.writes, object.id, kindProperty);
  return { ...operation, ifUnchangedSince };
}

function guardedDeletion({ id }: BoardObject, { gone }: Effects): HistoryOperation | null {
  const until = gone.get(id);
  return until === undefined ? null : { op: 'delete', object: id, ifUnchangedSince: until };
}

/** Up to which number the object has only own changes, or `null` if somebody else has worked on it. */
function untouchedUntil(object: BoardObject, situation: Situation): Seq | null {
  // The person has deleted these versions before, no matter who wrote them.
  const isBroughtBack =
    situation.isRepeating || situation.writes.get(writeKey(object.id)) === undefined;
  const known = isBroughtBack ? lastRestoration(object.id, situation) : 0;
  const until = ownUntil(situation.writes, object.id, known);
  if (until === null) return null;
  const isUntouched = propertiesOf(object).every(
    (property) => lastChange(object, property) <= until || isWaiting(object, property, situation),
  );
  return isUntouched ? until : null;
}

function isWaiting(
  { id }: BoardObject,
  property: string,
  { waitingWrites }: Pick<Situation, 'waitingWrites'>,
): boolean {
  return waitingWrites.has(writeKey(id, property)) || waitingWrites.has(writeKey(id));
}

function isOwn(object: BoardObject, property: string, situation: Situation): boolean {
  const own = lastOwnWrite(situation.writes, object.id, property);
  // Whoever locks an object wants it to stay as it is from then on.
  const isLockedSince =
    object.props.locked && property !== 'locked' && lastChange(object, 'locked') > own;
  if (isLockedSince) return false;
  return isWaiting(object, property, situation) || lastChange(object, property) <= own;
}

/** Restorations without a result, with what the person saw when asking for them. */
function waitingRestorations({ pending }: HistoryView): ReadonlyMap<Id, Seq> {
  const restorations = new Map<Id, Seq>();
  for (const { transaction, base } of pending) {
    for (const { op, object } of transaction.operations) {
      if (op === 'restore') restorations.set(object, base.seq);
    }
  }
  return restorations;
}

/** Up to which number the person has seen the object when bringing it back. */
function lastRestoration(id: Id, { restorations, writes }: Situation): Seq {
  return restorations.get(id) ?? writes.get(writeKey(id, restoration)) ?? 0;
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
