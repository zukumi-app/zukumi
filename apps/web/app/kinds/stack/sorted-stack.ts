import {
  arrangeInColumns,
  type Id,
  type Operation,
  type SortFacts,
  type SortKey,
} from '@zukumi/model';
import { inOrder } from './stack-operations';
import type { StackedNote } from './stacked-notes';

/** Puts notes with something in common next to each other, the first group on top. */
export function sortedStack(
  notes: readonly StackedNote[],
  by: SortKey,
  facts: Pick<SortFacts, 'votes' | 'authorDisplay'>,
): Operation[] {
  const columns = arrangeInColumns(notes, by, { ...facts, commonWords: new Set() });
  const sorted = new Set<Id>(columns.flatMap(({ notes: ids }) => ids));
  // Notes the order says nothing about go to the bottom.
  const rest = notes.map(({ id }) => id).filter((id) => !sorted.has(id));
  return inOrder([...sorted, ...rest]);
}
