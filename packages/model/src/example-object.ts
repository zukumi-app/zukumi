import type { Id } from './base.ts';
import { kinds, type ObjectKind, type PropsByKind } from './kinds/index.ts';
import { withSentProps, type AnyObjectOf, type BoardObject } from './objects.ts';
import { emptyTextField, type RichText, type TextField } from './rich-text.ts';

const place: { readonly x: number; readonly y: number; readonly order: string } = {
  x: 0,
  y: 0,
  order: 'V00000',
};

/** One line for each kind, so that the compiler checks every one of them by itself. */
const complete: {
  readonly [K in ObjectKind]: (props: Partial<PropsByKind[K]>) => PropsByKind[K];
} = {
  note: (props) => ({ ...place, ...kinds.note.defaults(), ...props }),
  text: (props) => ({ ...place, ...kinds.text.defaults(), ...props }),
  shape: (props) => ({ ...place, ...kinds.shape.defaults(), ...props }),
  // Its ends say where it is.
  connector: (props) => ({ ...place, ...kinds.connector.defaults(), x: 0, y: 0, ...props }),
  frame: (props) => ({ ...place, ...kinds.frame.defaults(), ...props }),
  stroke: (props) => ({ ...place, ...kinds.stroke.defaults(), ...props }),
  image: (props) => ({ ...place, ...kinds.image.defaults(), ...props }),
  table: (props) => ({ ...place, ...kinds.table.defaults(), ...props }),
  card: (props) => ({ ...place, ...kinds.card.defaults(), ...props }),
  kanban: (props) => ({ ...place, ...kinds.kanban.defaults(), ...props }),
  mindmap_node: (props) => ({ ...place, ...kinds.mindmap_node.defaults(), ...props }),
  sticker: (props) => ({ ...place, ...kinds.sticker.defaults(), ...props }),
  link_card: (props) => ({ ...place, ...kinds.link_card.defaults(), ...props }),
  lanes: (props) => ({ ...place, ...kinds.lanes.defaults(), ...props }),
  stack: (props) => ({ ...place, ...kinds.stack.defaults(), ...props }),
  person_figure: (props) => ({ ...place, ...kinds.person_figure.defaults(), ...props }),
  pad: (props) => ({ ...place, ...kinds.pad.defaults(), ...props }),
  hidden_sheet: (props) => ({ ...place, ...kinds.hidden_sheet.defaults(), ...props }),
};

/** A text field of the object with this text. */
export function exampleText(object: Id, text: string): TextField {
  const paragraph =
    text === ''
      ? { type: 'paragraph' as const }
      : { type: 'paragraph' as const, content: [{ type: 'text' as const, text }] };
  const content: RichText = { type: 'doc', content: [paragraph] };
  return { ...emptyTextField(object), content };
}

/** A saved object for a test: the usual properties of its kind, with some others. */
export function exampleObject<K extends ObjectKind>(
  kind: K,
  id: Id,
  props: Partial<PropsByKind[K]> = {},
  texts: Readonly<Record<string, TextField>> = {},
): AnyObjectOf<K> {
  return { id, kind, props: complete[kind](props), texts, createdSeq: 1, changedSeqs: {} };
}

/** The same with properties that a test puts together, so that their type does not say what they are. */
export function objectFromParts(
  kind: ObjectKind,
  id: Id,
  props: object,
  texts: Readonly<Record<string, TextField>> = {},
): BoardObject {
  return withSentProps(exampleObject(kind, id, {}, texts), props);
}
