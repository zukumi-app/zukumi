import type { ObjectTemplate } from '@zukumi/engine';
import { kinds, shapeStartSize, without } from '@zukumi/model';
import type { Preferences } from '@zukumi/model/service';

export type ToolDefaults = Preferences['toolDefaults'];

export interface Templates {
  readonly note: ObjectTemplate<'note'>;
  readonly text: ObjectTemplate<'text'>;
  readonly shape: ObjectTemplate<'shape'>;
  readonly connector: ObjectTemplate<'connector'>;
  readonly frame: ObjectTemplate<'frame'>;
  readonly stroke: ObjectTemplate<'stroke'>;
  readonly image: ObjectTemplate<'image'>;
  readonly table: ObjectTemplate<'table'>;
  readonly card: ObjectTemplate<'card'>;
  readonly kanban: ObjectTemplate<'kanban'>;
  readonly mindmap_node: ObjectTemplate<'mindmap_node'>;
  readonly sticker: ObjectTemplate<'sticker'>;
  readonly link_card: ObjectTemplate<'link_card'>;
  readonly lanes: ObjectTemplate<'lanes'>;
  readonly pad: ObjectTemplate<'pad'>;
}

/** What each tool creates: the last choices of the person on top of the usual values. */
export function templatesFrom(defaults: ToolDefaults): Templates {
  const { note, text, shape, connector, frame, stroke, card, table } = defaults;
  const noteDefaults = without(kinds.note.defaults(), 'author');
  return {
    note: { kind: 'note', props: { ...noteDefaults, ...note } },
    text: { kind: 'text', props: { ...kinds.text.defaults(), ...text } },
    shape: shapeTemplate(shape),
    connector: { kind: 'connector', props: { ...kinds.connector.defaults(), ...connector } },
    frame: { kind: 'frame', props: { ...kinds.frame.defaults(), ...frame } },
    stroke: {
      kind: 'stroke',
      props: { ...kinds.stroke.defaults(), tool: stroke.tool, ...stroke[stroke.tool] },
    },
    card: { kind: 'card', props: { ...kinds.card.defaults(), ...card } },
    table: { kind: 'table', props: { ...kinds.table.defaults(), ...table } },
    image: { kind: 'image', props: kinds.image.defaults() },
    kanban: { kind: 'kanban', props: kinds.kanban.defaults() },
    mindmap_node: { kind: 'mindmap_node', props: kinds.mindmap_node.defaults() },
    sticker: { kind: 'sticker', props: kinds.sticker.defaults() },
    link_card: { kind: 'link_card', props: kinds.link_card.defaults() },
    lanes: { kind: 'lanes', props: kinds.lanes.defaults() },
    // Its notes look like those the person writes otherwise.
    pad: { kind: 'pad', props: { ...kinds.pad.defaults(), ...note } },
  };
}

export function shapeTemplate(shape: ToolDefaults['shape']): ObjectTemplate<'shape'> {
  const size = shapeStartSize(shape.variant);
  return { kind: 'shape', props: { ...kinds.shape.defaults(), ...size, ...shape } };
}
