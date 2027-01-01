import { pluginNames, type PluginName } from '@zukumi/model/service';
import type { IconName } from '../look/icons';

export interface Entry {
  readonly name: BuildingBlock;
  readonly icon: IconName;
}

/** What a person can bring to the board, and the tools for it. */
export type BuildingBlock =
  | 'card'
  | 'comment'
  | 'connector'
  | 'document'
  | 'frame'
  | 'hand'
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

/** Everything there is, in the order of "Insert more". The toolbar shows some of it already. */
export const buildingBlocks: readonly Entry[] = [
  { name: 'note', icon: 'noteNormal' },
  { name: 'text', icon: 'text' },
  { name: 'shape', icon: 'rectangle' },
  { name: 'stroke', icon: 'pen' },
  { name: 'template', icon: 'template' },
  { name: 'frame', icon: 'frame' },
  { name: 'image', icon: 'picture' },
  { name: 'table', icon: 'table' },
  { name: 'document', icon: 'file' },
  { name: 'card', icon: 'card' },
  { name: 'sticker', icon: 'sticker' },
  { name: 'link_card', icon: 'link' },
  { name: 'list', icon: 'notes' },
  { name: 'kanban', icon: 'columns' },
  { name: 'lanes', icon: 'rows' },
  { name: 'mindmap_node', icon: 'mindmap' },
  { name: 'connector', icon: 'connect' },
  { name: 'comment', icon: 'comment' },
  { name: 'pad', icon: 'pad' },
  { name: 'room', icon: 'room' },
  { name: 'hand', icon: 'hand' },
  { name: 'laser', icon: 'laser' },
];

/** What nobody misses unless one of these plugins is on. */
const needs: Readonly<Partial<Record<BuildingBlock, readonly PluginName[]>>> = {
  document: pluginNames,
};

export function isUseful(block: BuildingBlock, isOn: (plugin: PluginName) => boolean): boolean {
  return needs[block]?.some(isOn) ?? true;
}

/** Whether it can already come onto the board, also in other ways than from this list. */
export function isOffered(block: BuildingBlock): boolean {
  return buildingBlocks.some(({ name }) => name === block);
}
