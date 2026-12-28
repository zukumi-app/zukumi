import type { Id, Point } from '../base.ts';
import type { OwnText } from '../client/queue.ts';
import { movedBy, withPlace } from '../geometry/object-geometry.ts';
import { creationLike } from '../creation.ts';
import type { BaseProps } from '../kinds/definition.ts';
import type { CreatableKind } from '../kinds/index.ts';
import { layerOrder } from '../layers.ts';
import { acceptsField } from '../object-changes.ts';
import { changedObject, type AnyObjectOf, type BoardObject } from '../objects.ts';
import type { Operation } from '../operations.ts';
import { orderBetween } from '../order.ts';
import { orderRun } from '../order-run.ts';
import { withCopiedReferences } from '../copied-references.ts';
import { emptyTextField, plainText } from '../rich-text.ts';
import { textUpdateFrom } from './document.ts';

type CreatableObject = AnyObjectOf<CreatableKind>;

/** Figures stand for people, and sheets for notes that nobody may see yet. */
function isClonable(object: BoardObject): object is CreatableObject {
  return object.kind !== 'person_figure' && object.kind !== 'hidden_sheet';
}

interface CloneOptions {
  newId: () => Id;
  /** How far the copies lie from the originals. */
  readonly by: Point;
  /** Neighbouring layers of the copies. */
  readonly order: { readonly below: string | null; readonly above: string | null };
  /** For objects from a file, which nobody here has written. */
  readonly origin?: 'import';
}

export interface Clones {
  readonly operations: Operation[];
  readonly texts: OwnText[];
}

/**
 * Creates copies with new ids. References among the objects lead to the copies, all others are
 * detached. A copy is neither locked nor protected. Figures of people cannot be copied.
 */
export function cloneOperations(objects: readonly BoardObject[], options: CloneOptions): Clones {
  const steps = cloneSteps(objects, options);
  let step = steps.next();
  while (step.done !== true) step = steps.next();
  return step.value;
}

/** The same with a stop after every object, because making thousands of texts takes long. */
export function* cloneSteps(
  objects: readonly BoardObject[],
  { by, order: { below, above }, origin, ...options }: CloneOptions,
): Generator<undefined, Clones> {
  const sorted = layerOrder(objects.filter(isClonable));
  const orders = orderRun(below, above, sorted.length);
  const copyOf = new Map(sorted.map(({ id }): [Id, Id] => [id, options.newId()]));
  const groups = new Set(sorted.flatMap(({ props }) => props.groups));
  const groupCopyOf = new Map([...groups].map((group): [Id, Id] => [group, options.newId()]));

  const creating: Operation[] = [];
  const writing: Operation[] = [];
  const texts: OwnText[] = [];
  for (const [index, original] of sorted.entries()) {
    const object = copyOf.get(original.id);
    if (object === undefined) continue;
    const linked = withCopiedReferences(original, copyOf);
    const moved = withPlace(linked, movedBy(linked, by));
    if (!isClonable(moved)) continue;
    const copy = copyAt(moved, {
      order: orders[index] ?? original.props.order,
      groups: original.props.groups.flatMap((group) => groupCopyOf.get(group) ?? []),
    });
    creating.push({ ...creationLike(copy, object), ...(origin !== undefined && { origin }) });
    for (const [field, { content }] of Object.entries(original.texts)) {
      // A former kind may have left a text that this one has no place for.
      if (plainText(content) === '' || !acceptsField(original, field)) continue;
      const empty = emptyTextField(object);
      const update = textUpdateFrom(content, empty);
      writing.push({ op: 'text', object, field, generation: empty.generation, update });
      texts.push({ object, field, content });
    }
    yield;
  }
  return { operations: [...creating, ...writing], texts };
}

/** The original at its new place, with everything that is only true for the original left out. */
function copyAt(
  original: CreatableObject,
  base: Pick<BaseProps, 'order' | 'groups'>,
): CreatableObject {
  const copy = changedObject(original, { ...base, locked: false, protected: false });
  if (copy.kind === 'note') return changedObject(copy, { pad: null });
  if (copy.kind !== 'frame') return copy;
  return changedObject(copy, { position: rightBehind(copy.props.position) });
}

/** Leaves the next whole step to others. */
function rightBehind(position: string): string {
  return orderBetween(position, orderBetween(position, null));
}
