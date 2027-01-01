import {
  objectIdOf,
  type BoardObject,
  type BoardState,
  type Entry,
  type EntryOperation,
  type Id,
  type Seq,
} from '@zukumi/model';

/** What the entries of one step say about an object. */
export interface Mark {
  readonly created: Id | null;
  readonly changed: Id | null;
  /** It has changed, but nobody can or may be named for it. */
  readonly isForgotten: boolean;
  /** Whoever changes it next is likely the one who may not be named, so it stays without a person. */
  readonly isSealed: boolean;
}

const nothing: Mark = { created: null, changed: null, isForgotten: false, isSealed: false };

/** A new place among the layers says nothing about what somebody has done with the object. */
export function isRelevant(operation: EntryOperation): boolean {
  if (operation.op === 'arrange' || operation.op === 'delete') return false;
  return operation.op !== 'set' || Object.keys(operation.props).some((name) => name !== 'order');
}

/**
 * Whether the object is a note nobody may be named for, or was one before it became another kind.
 * Those from a file have no author either, but that is no secret.
 */
export function isAnonymous({ kind, props, retained }: BoardObject): boolean {
  if (kind === 'note') return props.author === null && props.imported !== true;
  return retained?.['author'] === null && retained['imported'] !== true;
}

/** Those the operations are about, as they were before or as they have just been created. */
export function anonymousAmong(
  operations: readonly EntryOperation[],
  { objects }: Pick<BoardState, 'objects'>,
): Id[] {
  const touched = operations.flatMap((operation) =>
    operation.op === 'create' ? operation.object : (objects.get(objectIdOf(operation)) ?? []),
  );
  return [...new Set(touched.filter(isAnonymous).map(({ id }) => id))];
}

/** Whether it is a note, or was one, so that the setting for the names on notes applies to it. */
export function hasAuthor({ kind, retained }: BoardObject): boolean {
  return kind === 'note' || Object.hasOwn(retained ?? {}, 'author');
}

function hasNoAuthor(object: BoardObject | undefined): boolean {
  return object !== undefined && isAnonymous(object);
}

function openMark(actor: Id | null, isNew: boolean, before: Mark): Mark {
  if (isNew && actor !== null) return { ...nothing, created: actor };
  return { ...before, changed: actor, isForgotten: actor === null };
}

export function marksOf(
  entries: readonly Entry[],
  { objects }: Pick<BoardState, 'objects'>,
  actors: ReadonlyMap<Seq, Id>,
  {
    isIncognito,
    unnamed,
    fromTemplate,
  }: {
    readonly isIncognito: boolean;
    /** Made during Incognito, but saved only later. */
    readonly unnamed: ReadonlySet<Seq>;
    /** They have no author either, but that is no secret. */
    readonly fromTemplate: ReadonlySet<Id>;
  },
): ReadonlyMap<Id, Mark> {
  const marks = new Map<Id, Mark>();
  const created = new Map<Id, BoardObject>();

  const isFromIncognito = (seq: Seq): boolean => isIncognito || unnamed.has(seq);
  /** Changes by the server have none, and those from Incognito may have none. */
  const nameableBy = (seq: Seq): Id | null =>
    isFromIncognito(seq) ? null : (actors.get(seq) ?? null);

  const markOf = (operation: EntryOperation, seq: Seq, before: Mark): Mark => {
    // Objects that come back were created earlier. Whoever brings them back has only changed them.
    const isNew = operation.op === 'create' && operation.object.createdSeq === seq;
    const id = objectIdOf(operation);
    const object = created.get(id) ?? objects.get(id);
    const isNameless = hasNoAuthor(object) && !fromTemplate.has(id);
    const isToSeal = isNameless || (isNew && isFromIncognito(seq));
    return before.isSealed || isToSeal
      ? { ...nothing, isSealed: true }
      : openMark(nameableBy(seq), isNew, before);
  };

  for (const { seq, operations } of entries) {
    for (const operation of operations) {
      const id = objectIdOf(operation);
      if (operation.op === 'create') created.set(id, operation.object);
      if (!isRelevant(operation)) continue;
      marks.set(id, markOf(operation, seq, marks.get(id) ?? nothing));
    }
  }
  return marks;
}
