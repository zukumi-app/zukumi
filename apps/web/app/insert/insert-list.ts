import type { IconName } from '../look/icons';
import { findItems, type PaletteItem } from '../palette/find-items';
import { buildingBlocks, type BuildingBlock } from './building-blocks';
import { searchedTools } from './searched-tools';

interface InsertItem extends PaletteItem {
  readonly id: BuildingBlock;
  readonly icon: IconName;
}

/** Whoever looks for a sticky note wants a single one first, not a whole pad. */
const searchedBlocks = [...buildingBlocks, ...searchedTools].toSorted(
  (a, b) => Number(a.name === 'pad') - Number(b.name === 'pad'),
);

/** Building blocks whose name or other usual words contain what was searched for. */
export function insertItems(
  search: string,
  textsOf: (block: BuildingBlock) => Pick<PaletteItem, 'label' | 'words'>,
): InsertItem[] {
  // The toolbar shows its tools already, so they only appear in a search.
  const blocks = search.trim() === '' ? buildingBlocks : searchedBlocks;
  return findItems(
    search,
    blocks.map(({ name, icon }): InsertItem => ({ id: name, icon, ...textsOf(name) })),
    [],
  );
}
