import type { Id, Rect } from '@zukumi/model';
import type { RoundInfo } from '@zukumi/model/service';
import type { BoardCore } from './core';

type SortRound = (area: RoundInfo['area']) => void;

/** Sorts the notes of a round. */
export function roundSorting(core: BoardCore): SortRound {
  /**
   * Offers to sort the notes of a round: those in its area, or on the whole board what it has shown.
   * After a reload nothing tells these apart, so it takes all notes.
   */
  function sortRound(area: RoundInfo['area']): void {
    const session = core.desk?.session ?? null;
    if (session === null) return;
    if (area.type !== 'board') {
      sortArea(area.rect);
      return;
    }
    const { view, revealed } = session;
    const isNote = (id: Id): boolean => view.get(id)?.kind === 'note';
    const shown = [...revealed].filter(isNote);
    sortNotes(shown.length > 0 ? shown : [...view.ids()].filter(isNote));
  }

  /** Selects the notes in a part of the board and offers to sort them. */
  function sortArea(area: Rect): void {
    const view = core.desk?.session?.view;
    if (core.desk === null || view === undefined) return;
    const { engine } = core.desk;
    const isInside = (id: Id): boolean => {
      const bounds = engine.bounds(id);
      if (view.get(id)?.kind !== 'note' || bounds === null) return false;
      const [x, y] = [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2];
      return x >= area.x && y >= area.y && x <= area.x + area.width && y <= area.y + area.height;
    };
    sortNotes([...view.ids()].filter(isInside));
  }

  function sortNotes(notes: readonly Id[]): void {
    core.desk?.engine.select(notes);
    // The selection reaches the page with the next picture.
    requestAnimationFrame(() => {
      if (core.arranging.arranging.canArrange.value) core.goals.arrange('sort');
    });
  }

  return sortRound;
}
