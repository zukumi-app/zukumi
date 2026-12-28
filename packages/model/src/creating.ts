import type { Id } from './base.ts';
import type { BaseProps } from './kinds/definition.ts';
import type { CreatableKind } from './kinds/index.ts';
import type { CreateOperation, WritableProps } from './operations.ts';
import type { NewPlace } from './creation.ts';

/** Everything about a new object but its place and layer. */
type Look<K extends CreatableKind> = Omit<WritableProps<K>, keyof BaseProps>;

/** One line for each kind, so that the compiler checks every one of them by itself. */
const placed: {
  readonly [K in CreatableKind]: (look: Look<K>, place: NewPlace) => WritableProps<K>;
} = {
  note: (look, place) => ({ ...look, ...place }),
  text: (look, place) => ({ ...look, ...place }),
  shape: (look, place) => ({ ...look, ...place }),
  // Its ends say where it lies.
  connector: (look, { order }) => ({ ...look, x: 0, y: 0, order }),
  frame: (look, place) => ({ ...look, ...place }),
  stroke: (look, place) => ({ ...look, ...place }),
  image: (look, place) => ({ ...look, ...place }),
  table: (look, place) => ({ ...look, ...place }),
  card: (look, place) => ({ ...look, ...place }),
  kanban: (look, place) => ({ ...look, ...place }),
  mindmap_node: (look, place) => ({ ...look, ...place }),
  sticker: (look, place) => ({ ...look, ...place }),
  link_card: (look, place) => ({ ...look, ...place }),
  lanes: (look, place) => ({ ...look, ...place }),
  stack: (look, place) => ({ ...look, ...place }),
  person_figure: (look, place) => ({ ...look, ...place }),
  pad: (look, place) => ({ ...look, ...place }),
};

/** What a template stands for, at a place of the board. */
export function creationOf<K extends CreatableKind>(
  { kind, props }: { readonly kind: K; readonly props: Look<K> },
  object: Id,
  place: NewPlace,
): CreateOperation<K> {
  return { op: 'create', object, kind, props: placed[kind](props, place) };
}
