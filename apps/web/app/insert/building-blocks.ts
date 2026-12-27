import type { IconName } from '../look/icons';

interface Entry {
  readonly name: BuildingBlock;
  readonly icon: IconName;
}

/** What a person can bring to the board, most of it without a place of its own in the toolbar. */
export type BuildingBlock =
  | 'card'
  | 'connector'
  | 'frame'
  | 'image'
  | 'kanban'
  | 'lanes'
  | 'laser'
  | 'link_card'
  | 'list'
  | 'mindmap_node'
  | 'note'
  | 'shape'
  | 'pad'
  | 'room'
  | 'sticker'
  | 'stroke'
  | 'table'
  | 'template'
  | 'text';

/** What a person finds under "Insert more", in this order. */
export const buildingBlocks: readonly Entry[] = [
  { name: 'template', icon: 'template' },
  { name: 'frame', icon: 'frame' },
  { name: 'image', icon: 'picture' },
  { name: 'table', icon: 'table' },
  { name: 'card', icon: 'card' },
  { name: 'kanban', icon: 'columns' },
  { name: 'lanes', icon: 'rows' },
  { name: 'mindmap_node', icon: 'mindmap' },
  { name: 'sticker', icon: 'sticker' },
  { name: 'link_card', icon: 'link' },
  { name: 'list', icon: 'list' },
  { name: 'connector', icon: 'connect' },
  { name: 'pad', icon: 'pad' },
  { name: 'room', icon: 'room' },
  { name: 'laser', icon: 'laser' },
];

/** Whether it can already come onto the board, also in other ways than from this list. */
export function isOffered(block: BuildingBlock): boolean {
  return buildingBlocks.some(({ name }) => name === block);
}

/** Tools of the toolbar that people look for here as well. */
export const searchedTools: readonly Entry[] = [
  { name: 'note', icon: 'noteNormal' },
  { name: 'text', icon: 'text' },
  { name: 'shape', icon: 'rectangle' },
  { name: 'stroke', icon: 'pen' },
];
