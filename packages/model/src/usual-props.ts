import type { BaseProps } from './kinds/definition.ts';
import { kinds, type ObjectKind, type PropsByKind } from './kinds/index.ts';

type Place = Pick<BaseProps, 'x' | 'y' | 'order'>;

/** One line for each kind, so that the compiler checks every one of them by itself. */
const usual: {
  readonly [K in ObjectKind]: (place: Place) => PropsByKind[K];
} = {
  note: (place) => ({ ...kinds.note.defaults(), ...place }),
  text: (place) => ({ ...kinds.text.defaults(), ...place }),
  shape: (place) => ({ ...kinds.shape.defaults(), ...place }),
  // Its ends say where it is.
  connector: (place) => ({ ...kinds.connector.defaults(), ...place, x: 0, y: 0 }),
  frame: (place) => ({ ...kinds.frame.defaults(), ...place }),
  stroke: (place) => ({ ...kinds.stroke.defaults(), ...place }),
  image: (place) => ({ ...kinds.image.defaults(), ...place }),
  table: (place) => ({ ...kinds.table.defaults(), ...place }),
  card: (place) => ({ ...kinds.card.defaults(), ...place }),
  kanban: (place) => ({ ...kinds.kanban.defaults(), ...place }),
  mindmap_node: (place) => ({ ...kinds.mindmap_node.defaults(), ...place }),
  sticker: (place) => ({ ...kinds.sticker.defaults(), ...place }),
  link_card: (place) => ({ ...kinds.link_card.defaults(), ...place }),
  lanes: (place) => ({ ...kinds.lanes.defaults(), ...place }),
  stack: (place) => ({ ...kinds.stack.defaults(), ...place }),
  person_figure: (place) => ({ ...kinds.person_figure.defaults(), ...place }),
  pad: (place) => ({ ...kinds.pad.defaults(), ...place }),
  hidden_sheet: (place) => ({ ...kinds.hidden_sheet.defaults(), ...place }),
};

/** All properties a kind has, as they usually are. */
export function usualProps<K extends ObjectKind>(kind: K, place: Place): PropsByKind[K] {
  return usual[kind](place);
}
