import type { IconName } from '../look/icons';
import { findItems, type PaletteItem } from '../palette/find-items';
import { buildingBlocks, type BuildingBlock } from './building-blocks';

interface InsertItem extends PaletteItem {
  readonly id: BuildingBlock;
  readonly icon: IconName;
  /** The toolbar shows it as well. */
  readonly isInBar: boolean;
}

/**
 * Building blocks whose name or other usual words contain what was searched for. Without a search
 * only those that the toolbar does not show right now.
 */
export function insertItems(
  search: string,
  textsOf: (block: BuildingBlock) => Pick<PaletteItem, 'label' | 'words'>,
  inBar: readonly string[],
): InsertItem[] {
  const items = buildingBlocks.map(({ name, icon }): InsertItem => ({
    id: name,
    icon,
    isInBar: inBar.includes(name),
    ...textsOf(name),
  }));
  return search.trim() === ''
    ? items.filter(({ isInBar }) => !isInBar)
    : findItems(search, items, []);
}
