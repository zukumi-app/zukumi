import type { BoardObject } from '@zukumi/model';
import { showNotice } from '~/notice/notices';
import { isFixed } from '~/selection/fixed';
import { canUnlock } from '~/selection/unlocking';
import type { BoardPlaces } from '~/selection/into-frame';
import type { BoardCore } from './core';

export interface BoardPlacesPart {
  readonly returnFocus: () => void;
  readonly boardPlaces: (areForHidden?: boolean) => BoardPlaces | null;
  readonly explainAnchored: (objects?: readonly BoardObject[]) => void;
  /** Says why nothing is deleted, and what to do about it. */
  readonly explainFixed: () => void;
  readonly endMoving: () => void;
}

/** Where things are, and why some stay there. */
export function useBoardPlaces(core: BoardCore): BoardPlacesPart {
  /** For own hidden notes nothing else may change, and for everything else they do not count. */
  function boardPlaces(areForHidden = false): BoardPlaces | null {
    const view = core.desk?.session?.view;
    if (view === undefined) return null;
    return {
      view,
      boundsOf: (id) => core.desk?.engine.bounds(id) ?? null,
      isFixed: (object) => areForHidden || isFixed(object, core.habits.mayProtect.value),
      isUnseen: (id) => !areForHidden && core.objects.isHidden(id),
    };
  }

  function endMoving(): void {
    core.state.isMoving.value = false;
    if (core.isActingInOutline) returnFocus();
  }

  /** To where the person has been acting. */
  function returnFocus(): void {
    if (core.isActingInOutline && core.outline.outlinePanel.value !== null)
      core.outline.outlinePanel.value.focus();
    else core.desk?.engine.focus();
  }

  /** Says why something stays where it is, as nothing would happen otherwise. */
  function explainAnchored(objects: readonly BoardObject[] = core.movable.movable.value): void {
    const holders = objects.filter(core.movable.isAnchored);
    if (holders.length === 0) return;
    const isHeldByHidden = holders.some(core.movable.holdsHidden);
    showNotice({
      text: core.tellers.text(
        isHeldByHidden ? 'selection.holdsHidden' : 'selection.holdsProtected',
      ),
    });
  }

  function explainFixed(): void {
    const mayProtect = core.habits.mayProtect.value;
    const selected = core.objects.selected.value;
    const isStuck = selected.length > 0 && selected.every((object) => isFixed(object, mayProtect));
    if (!isStuck || !core.phase.mayEdit.value) return;
    if (selected.some((object) => canUnlock(object, mayProtect)))
      showNotice({ text: core.tellers.text('selection.unlockFirst') });
    else if (selected.every(({ props }) => props.protected))
      showNotice({ text: core.tellers.text('selection.onlyFull') });
  }

  return { returnFocus, boardPlaces, explainAnchored, explainFixed, endMoving };
}
