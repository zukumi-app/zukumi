import { kinds } from '@zukumi/model';
import type { ObjectTemplate, ToolKind } from '../src/index.ts';

const { rotation, format, scale, color, fontSizeLimit, assignee, rank, pad } =
  kinds.note.defaults();
/** The server names the author. */
const note = { rotation, format, scale, color, fontSizeLimit, assignee, rank, pad };

/** What the tools create on the pages for developers. */
export const templates = {
  note: { kind: 'note', props: note },
  text: { kind: 'text', props: kinds.text.defaults() },
  shape: { kind: 'shape', props: kinds.shape.defaults() },
  connector: { kind: 'connector', props: kinds.connector.defaults() },
  frame: { kind: 'frame', props: kinds.frame.defaults() },
  stroke: { kind: 'stroke', props: kinds.stroke.defaults() },
  image: { kind: 'image', props: kinds.image.defaults() },
  table: { kind: 'table', props: kinds.table.defaults() },
  card: { kind: 'card', props: kinds.card.defaults() },
  kanban: { kind: 'kanban', props: kinds.kanban.defaults() },
  mindmap_node: { kind: 'mindmap_node', props: kinds.mindmap_node.defaults() },
  sticker: { kind: 'sticker', props: kinds.sticker.defaults() },
  link_card: { kind: 'link_card', props: kinds.link_card.defaults() },
  lanes: { kind: 'lanes', props: kinds.lanes.defaults() },
  pad: { kind: 'pad', props: kinds.pad.defaults() },
} satisfies { [K in ToolKind]: ObjectTemplate<K> };
