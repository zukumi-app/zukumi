import { type Id, type Point } from '../base.ts';
import { type OwnText } from '../client/queue.ts';
import { movedBy } from '../geometry/object-geometry.ts';
import { kindDefinition } from '../kinds/index.ts';
import { layerOrder } from '../layers.ts';
import { type BoardObject } from '../objects.ts';
import { type CreateOperation, type Operation } from '../operations.ts';
import { orderBetween } from '../order.ts';
import { orderRun } from '../order-run.ts';
import { withCopiedReferences } from '../references.ts';
import { emptyTextField, plainText } from '../rich-text.ts';
import { textUpdateFrom } from './document.ts';

interface CloneOptions {
  newId(): Id;
  /** How far the copies lie from the originals. */
  readonly by: Point;
  /** Neighbouring layers of the copies. */
  readonly order: { readonly below: string | null; readonly above: string | null };
  /** For objects from a file, which nobody here has written. */
  readonly origin?: 'import';
}

/**
 * Creates copies with new ids. References among the objects lead to the copies, all others are
 * detached. A copy is neither locked nor protected. Figures of people cannot be copied.
 */
export function cloneOperations(
  objects: readonly BoardObject[],
  { by, order: { below, above }, origin, ...options }: CloneOptions,
): { operations: Operation[]; texts: OwnText[] } {
  const sorted = layerOrder(objects.filter(({ kind }) => kind !== 'person_figure'));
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
    const props = {
      ...writableProps(linked),
      ...movedBy(linked, by),
      order: orders[index] ?? original.props.order,
      groups: original.props.groups.flatMap((group) => groupCopyOf.get(group) ?? []),
      locked: false,
      protected: false,
      ...(original.kind === 'note' && { pad: null }),
      ...(original.kind === 'frame' && { position: rightBehind(original.props.position) }),
    };
    // The properties are those of the kind, which the compiler cannot follow through the copy.
    creating.push({
      op: 'create',
      object,
      kind: original.kind,
      props,
      ...(origin !== undefined && { origin }),
    } as CreateOperation);
    for (const [field, { content }] of Object.entries(original.texts)) {
      if (plainText(content) === '') continue;
      const empty = emptyTextField(object);
      const update = textUpdateFrom(content, empty);
      writing.push({ op: 'text', object, field, generation: empty.generation, update });
      texts.push({ object, field, content });
    }
  }
  return { operations: [...creating, ...writing], texts };
}

function writableProps({ kind, props }: BoardObject): Record<string, unknown> {
  const reserved: readonly string[] = kindDefinition(kind).serverProps;
  return Object.fromEntries(Object.entries(props).filter(([name]) => !reserved.includes(name)));
}

/** Leaves the next whole step to others. */
function rightBehind(position: string): string {
  return orderBetween(position, orderBetween(position, null));
}
