import type { Intent } from '@zukumi/engine';
import type { BoardObject } from '@zukumi/model';
import { foreignNotesToConfirm } from '~/selection/foreign-notes';
import { currentMe } from '~/session/session';
import type { BoardCore } from './core';

export interface BoardRemovingPart {
  readonly remove: (objects?: readonly BoardObject[]) => void;
  readonly mayDelete: (objects: readonly BoardObject[]) => boolean;
}

/** Deletes what is selected. */
export function useBoardRemoving(core: BoardCore): BoardRemovingPart {
  function remove(objects?: readonly BoardObject[]): void {
    core.places.explainAnchored(objects);
    if (objects === undefined) core.places.explainFixed();
    core.desk?.engine.run({ type: 'delete' });
  }

  /** Asks if too many notes of others would go with it. */
  function mayDelete(objects: readonly BoardObject[]): boolean {
    const count = foreignNotesToConfirm(objects, currentMe.value?.person.id ?? null);
    if (count === null) return true;
    core.state.deleting.value = { count, objects: objects.map(({ id }) => id) };
    return false;
  }

  return { remove, mayDelete };
}

export interface BoardMenusPart {
  readonly openMenu: (intent: Extract<Intent, { type: 'menu' }>) => void;
}

/** The menu and what it opens. */
export function useBoardMenus(core: BoardCore): BoardMenusPart {
  function openMenu({ at }: Extract<Intent, { type: 'menu' }>): void {
    core.isActingInOutline = false;
    core.state.menu.value = at;
  }

  return { openMenu };
}
