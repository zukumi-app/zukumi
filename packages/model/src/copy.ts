import { type Id } from './base.ts';
import { unveiled, withoutEditingState, withoutPeople } from './copies.ts';
import { kindDefinition } from './kinds/index.ts';
import { withProps } from './object-changes.ts';
import { completeObject, type BoardObject, type BoardState } from './objects.ts';
import { detachedReferences, referenceValue, withCopiedReferences } from './references.ts';
import { type RichText, type TextField } from './rich-text.ts';
import { type ServerOperation } from './server-change.ts';
import { isSameValue } from './values.ts';

const leftOutKinds: ReadonlySet<string> = new Set(['hidden_sheet', 'person_figure']);

export interface CopyOptions {
  newId(): Id;
  /** Whether authors and assignees stay, as in a duplicate, or not, as in a template. */
  readonly people: 'kept' | 'left_out';
}

export interface CopiedObjects {
  /** As the first entry of a new board. Their texts have no editing state yet. */
  readonly objects: BoardObject[];
  /** New ids by old ones, for everything that names an object. */
  readonly ids: ReadonlyMap<Id, Id>;
  /** New ids of the images by old ones. Every board has its own. */
  readonly images: ReadonlyMap<Id, Id>;
}

/**
 * Copies with new ids that share nothing with the originals. References among the objects lead to
 * the copies, all others are detached. What stands for a hidden note or for a person stays behind.
 */
export function copyObjects(
  originals: Iterable<BoardObject>,
  { people, ...options }: CopyOptions,
): CopiedObjects {
  const ids = new Map<Id, Id>();
  const groups = new Map<Id, Id>();
  const images = new Map<Id, Id>();
  const copyOf = (known: Map<Id, Id>, id: Id): Id => {
    const copy = known.get(id) ?? options.newId();
    known.set(id, copy);
    return copy;
  };
  const copied = [...originals].filter(({ kind }) => !leftOutKinds.has(kind));
  for (const { id } of copied) copyOf(ids, id);
  const objects = copied.map((original): BoardObject => {
    const linked = withCopiedReferences(unveiled(withoutEditingState(original)), ids);
    const { retained: _, ...object } = people === 'kept' ? linked : withoutPeople(linked);
    const id = copyOf(ids, original.id);
    const texts = Object.entries(object.texts).map(([name, field]) => [
      name,
      { ...field, generation: id },
    ]);
    const copy = {
      ...object,
      id,
      texts: Object.fromEntries(texts) as BoardObject['texts'],
      createdSeq: 1,
      changedSeqs: {},
    };
    return withProps(copy, {
      groups: object.props.groups.map((group) => copyOf(groups, group)),
      ...(object.kind === 'image' && { media: copyOf(images, object.props.media) }),
    });
  });
  return { objects, ids, images };
}

/** Makes a text somebody can write in. Its updates never mix with those of the text before. */
export type NewText = (object: Id, field: string, content: RichText) => TextField;

export function withNewTexts(object: BoardObject, newText: NewText): BoardObject {
  const texts = Object.entries(object.texts).map(([field, { content }]) => [
    field,
    newText(object.id, field, content),
  ]);
  return { ...object, texts: Object.fromEntries(texts) as BoardObject['texts'] };
}

/**
 * The objects without the given ones and everything that is attached to them. Otherwise the rest
 * would tell that there is something.
 */
export function withoutHidden(
  objects: readonly BoardObject[],
  hidden: ReadonlySet<Id>,
): BoardObject[] {
  if (hidden.size === 0) return [...objects];
  const attached = Map.groupBy(
    objects.flatMap((object) =>
      targetsOf(object).map((target) => ({ target, attached: object.id })),
    ),
    ({ target }) => target,
  );
  const leftOut = new Set(hidden);
  for (const id of leftOut) for (const each of attached.get(id) ?? []) leftOut.add(each.attached);
  return objects.filter(({ id }) => !leftOut.has(id));
}

/** Detaches references to objects that are missing in an old version, because they are gone for good. */
export function withoutLooseEnds(objects: readonly BoardObject[]): BoardObject[] {
  const ids = new Set(objects.map(({ id }) => id));
  return objects.map((object) => {
    const props = detachedReferences(
      object,
      (id) => ids.has(id),
      () => undefined,
    );
    return props === null ? object : withProps(object, props);
  });
}

interface RestoreOptions {
  /** Hidden right now. They stay as they are, with everything that is attached to them. */
  readonly hidden: ReadonlySet<Id>;
  readonly newText: NewText;
}

/**
 * Turns the board into an older version of itself. Objects that are the same keep their numbers, so
 * waiting changes of others to them still apply. Only a text that differs is replaced.
 */
export function restoreOperations(
  state: BoardState,
  version: readonly BoardObject[],
  { hidden, newText }: RestoreOptions,
): ServerOperation[] {
  // Whether something is hidden is no part of a version, it depends on what is kept elsewhere now.
  const visible = withoutHidden(
    version.map((object) => unveiled(completeObject(object))),
    hidden,
  );
  const wanted = new Map(visible.map((object) => [object.id, object]));
  const untouched = new Set([
    ...hidden,
    ...version.flatMap(({ id }) => (wanted.has(id) ? [] : [id])),
  ]);
  const stays = (id: Id): boolean => wanted.has(id) || (untouched.has(id) && state.objects.has(id));
  const lastKnown = (id: Id): BoardObject | undefined => state.objects.get(id);

  const detaching = [...untouched].flatMap((id): ServerOperation[] => {
    const object = state.objects.get(id);
    const props = object && detachedReferences(object, stays, lastKnown);
    return props ? [{ op: 'set', object: id, props }] : [];
  });
  const deleting = [...state.objects.keys()].flatMap((id): ServerOperation[] =>
    stays(id) ? [] : [{ op: 'delete', object: id }],
  );
  const putting = visible.flatMap((object): ServerOperation[] => {
    const current = state.objects.get(object.id);
    if (current !== undefined && isSameValue(contentOf(current), contentOf(object))) return [];
    const {
      createdSeq: _created,
      changedSeqs: _changed,
      ...restored
    } = withNewTexts(object, (id, field, content) => {
      const now = current?.texts[field];
      return now && isSameValue(now.content, content) ? now : newText(id, field, content);
    });
    return [{ op: 'put', object: restored }];
  });
  return [...detaching, ...deleting, ...putting];
}

/** What somebody sees or has chosen, without numbers and editing state. */
function contentOf({ kind, props, retained, texts }: BoardObject): unknown {
  const contents = Object.entries(texts).map(([field, { content }]) => [field, content]);
  return {
    kind,
    props,
    retained: retained ?? null,
    texts: Object.fromEntries(contents) as unknown,
  };
}

function targetsOf(object: BoardObject): Id[] {
  return kindDefinition(object.kind).references.flatMap(
    (reference) => reference.targetOf(referenceValue(object, reference)) ?? [],
  );
}
