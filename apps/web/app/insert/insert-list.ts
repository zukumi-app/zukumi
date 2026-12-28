import type { Template } from '@zukumi/model/service';
import type { IconName } from '../look/icons';
import { findItems, type PaletteItem } from '../palette/find-items';
import { buildingBlocks, type BuildingBlock } from './building-blocks';
import { searchedTools } from './searched-tools';

interface InsertItem extends PaletteItem {
  readonly icon: IconName;
  readonly what:
    | { readonly type: 'block'; readonly block: BuildingBlock }
    | { readonly type: 'template'; readonly template: Template };
}

/** Whoever looks for a sticky note wants a single one first, not a whole pad. */
const searchedBlocks = [...buildingBlocks, ...searchedTools].toSorted(
  (a, b) => Number(a.name === 'pad') - Number(b.name === 'pad'),
);

/** Building blocks and templates whose name or other usual words contain what was searched for. */
export function insertItems(
  search: string,
  templates: readonly Template[],
  textsOf: (block: BuildingBlock) => Pick<PaletteItem, 'label' | 'words'>,
): InsertItem[] {
  // The toolbar shows its tools already, so they only appear in a search.
  const blocks = search.trim() === '' ? buildingBlocks : searchedBlocks;
  return findItems(
    search,
    [
      ...blocks.map(({ name: block, icon }): InsertItem => ({
        id: block,
        icon,
        ...textsOf(block),
        what: { type: 'block', block },
      })),
      ...templates.map((template): InsertItem => ({
        id: `template:${template.key}`,
        icon: 'template',
        label: template.name,
        words: template.purpose,
        what: { type: 'template', template },
      })),
    ],
    [],
  );
}
