import type { Id } from './base.ts';
import { kinds, type CreatableKind, type PropsByKind } from './kinds/index.ts';
import type { AnyObjectOf, BoardObject, ObjectOf } from './objects.ts';
import type { CreateOperation, WritableProps } from './operations.ts';
import { emptyTextField } from './rich-text.ts';
import { without } from './typed-object.ts';

/** One line for each kind, so that the compiler checks every one of them by itself. */
const complete: {
  readonly [K in CreatableKind]: (props: WritableProps<K>) => PropsByKind[K];
} = {
  note: (props) => ({ ...kinds.note.defaults(), ...props }),
  text: (props) => ({ ...kinds.text.defaults(), ...props }),
  shape: (props) => ({ ...kinds.shape.defaults(), ...props }),
  connector: (props) => ({ ...kinds.connector.defaults(), ...props }),
  // Only the server hides contents, whatever a browser claims.
  frame: (props) => ({ ...kinds.frame.defaults(), ...props, isVeiled: false }),
  stroke: (props) => ({ ...kinds.stroke.defaults(), ...props }),
  image: (props) => ({ ...kinds.image.defaults(), ...props }),
  table: (props) => ({ ...kinds.table.defaults(), ...props }),
  card: (props) => ({ ...kinds.card.defaults(), ...props }),
  kanban: (props) => ({ ...kinds.kanban.defaults(), ...props }),
  mindmap_node: (props) => ({ ...kinds.mindmap_node.defaults(), ...props }),
  sticker: (props) => ({ ...kinds.sticker.defaults(), ...props }),
  link_card: (props) => ({ ...kinds.link_card.defaults(), ...props }),
  lanes: (props) => ({ ...kinds.lanes.defaults(), ...props }),
  stack: (props) => ({ ...kinds.stack.defaults(), ...props }),
  person_figure: (props) => ({ ...kinds.person_figure.defaults(), ...props }),
  pad: (props) => ({ ...kinds.pad.defaults(), ...props }),
};

function objectFrom<K extends CreatableKind>(
  { object: id, kind, props }: { object: Id; kind: K; props: WritableProps<K> },
  texts: ObjectOf<K>['texts'],
): AnyObjectOf<K> {
  return { id, kind, props: complete[kind](props), texts, createdSeq: 0, changedSeqs: {} };
}

/** The object a creation leads to, before the server has seen it. */
export function createdObject(creation: CreateOperation): BoardObject {
  const fields = kinds[creation.kind].textFields;
  const texts = Object.fromEntries(fields.map((field) => [field, emptyTextField(creation.object)]));
  return objectFrom(creation, texts);
}

/** What a browser may write of an object. */
const writable: {
  readonly [K in CreatableKind]: (props: PropsByKind[K]) => WritableProps<K>;
} = {
  note: (props) => without(props, 'author', 'imported'),
  text: (props) => props,
  shape: (props) => props,
  connector: (props) => props,
  frame: (props) => without(props, 'isVeiled'),
  stroke: (props) => props,
  image: (props) => props,
  table: (props) => props,
  card: (props) => props,
  kanban: (props) => props,
  mindmap_node: (props) => props,
  sticker: (props) => props,
  link_card: (props) => props,
  lanes: (props) => props,
  stack: (props) => props,
  person_figure: (props) => props,
  pad: (props) => props,
};

/** The creation of an object that looks like the given one. */
export function creationLike<K extends CreatableKind>(
  { kind, props }: { readonly kind: K; readonly props: PropsByKind[K] },
  object: Id,
): CreateOperation<K> {
  return { op: 'create', object, kind, props: writable[kind](props) };
}

/** Where a new object goes. */
export interface NewPlace {
  readonly x: number;
  readonly y: number;
  readonly order: string;
  readonly parent?: Id | null;
}
