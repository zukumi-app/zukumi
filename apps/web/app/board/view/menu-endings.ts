import type { Id } from '@zukumi/model';
import { isAssignable, type Assignable } from '@zukumi/model';
import type { BoardCore } from './core';

export interface BoardMenuEndingsPart {
  readonly heightOf: (id: Id) => number | undefined;
  readonly assigned: ComputedRef<readonly Assignable[]>;
  readonly endAssigning: () => void;
  readonly endDeleting: (isConfirmed: boolean) => void;
  readonly closeMenu: () => void;
}

/** What the menus and dialogs for objects are about, and how they end. */
export function useBoardMenuEndings(core: BoardCore): BoardMenuEndingsPart {
  const { assigningState } = core.naming;

  /** Before the object is turned. */
  function heightOf(id: Id): number | undefined {
    const object = core.desk?.session?.view.get(id);
    return object === undefined ? undefined : core.desk?.engine.sizeOf(object).height;
  }

  /** What the open menu is about. Others may delete it meanwhile. */
  const assigned = computed<readonly Assignable[]>(() => {
    toValue(core.state.revision);
    const view = core.desk?.session?.view;
    const objects = core.state.assigning.value?.objects.flatMap((id) => view?.get(id) ?? []) ?? [];
    const mayAssign = assigningState.value === 'on' && core.phase.mayEdit.value;
    return mayAssign ? objects.filter((each) => isAssignable(each)) : [];
  });

  function endAssigning(): void {
    core.state.assigning.value = null;
    core.places.returnFocus();
  }

  function endDeleting(isConfirmed: boolean): void {
    const objects = core.state.deleting.value?.objects ?? [];
    core.state.deleting.value = null;
    if (isConfirmed) core.desk?.delete(objects);
    else core.desk?.engine.select(objects);
    core.places.returnFocus();
  }

  /** The menu has no button of its own that could take the focus back. */
  function closeMenu(): void {
    core.state.menu.value = null;

    // What was chosen may have opened a text, which has the focus by now.
    const leadsOn = [
      core.state.measuringAt.value,
      core.state.assigning.value,
      core.state.informing.value,
    ].some((it) => it !== null);
    if (core.writing.writing.object.value === null && !leadsOn) core.places.returnFocus();
  }

  return { heightOf, assigned, endAssigning, endDeleting, closeMenu };
}
