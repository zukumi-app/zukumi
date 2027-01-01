import type { BuildingBlock } from './building-blocks';

/** Name of a building block, and other usual words people look for. */
export function useBlockTexts(): (block: BuildingBlock) => {
  readonly label: string;
  readonly words: string;
} {
  const text = useText();

  function labelOf(block: BuildingBlock): string {
    if (block === 'list') return text('insert.list');
    if (block === 'stroke') return text('commands.pen');
    if (
      block === 'note' ||
      block === 'text' ||
      block === 'shape' ||
      block === 'room' ||
      block === 'hand' ||
      block === 'comment' ||
      block === 'laser'
    ) {
      return text(`commands.${block}`);
    }
    return text(`tools.${block}`);
  }
  return (block) => ({ label: labelOf(block), words: text(`insert.words.${block}`) });
}
