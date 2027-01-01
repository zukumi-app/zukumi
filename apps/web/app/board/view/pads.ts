import type { Id, Right } from '@zukumi/model';
import type { CommandContext } from '~/commands/command';
import { isExportOffered } from '~/exporting/offered';
import { closedPads, padBadges } from '~/notes/pads';
import { currentMe } from '~/session/session';
import type { Badge } from '@zukumi/engine';
import { isOutOfReach } from '~/connection/out-of-reach';
import type { SessionState } from '~/connection/session-contract';
import type { BoardCore } from './core';
import type { Now } from './types';

export interface BoardPadsPart {
  readonly ownId: ComputedRef<string>;
  readonly badges: ComputedRef<Badge[]>;
  readonly closed: ComputedRef<ReadonlySet<Id>>;
}

/** Pads, and what stands at the corners of objects. */
export function useBoardPads(core: BoardCore): BoardPadsPart {
  const { props } = core;
  const { boardView } = core.objects;
  const ownId = computed(() => currentMe.value?.person.id ?? '');

  /** Pads the person can take nothing from right now. */
  const closed = computed<ReadonlySet<Id>>((before = new Set()) => {
    if (boardView.value === null) return before;
    const pads = closedPads(boardView.value, ownId.value, props.incognito !== null);
    // Most changes of the board have nothing to do with pads.
    return pads.symmetricDifference(before).size === 0 ? before : pads;
  });

  watch(closed, (pads) => core.desk?.engine.update({ closedPads: pads }));
  const padSigns = computed(() => {
    toValue(core.naming.peopleRevision);
    // A name at a pad would be one on the board.
    if (boardView.value === null || props.incognito !== null) return [];
    return padBadges(boardView.value, ownId.value, core.naming.nameOf);
  });

  /** Everything that stands at the corners of objects. */
  const badges = computed(() => [
    ...padSigns.value,
    ...core.arranging.reactions.badges.value,
    ...core.connecting.ballot.badges.value,
  ]);

  watch(badges, (shown) => core.desk?.engine.setBadges(shown));

  return { ownId, badges, closed };
}

export interface BoardCommandsPart {
  readonly commandContext: ComputedRef<CommandContext>;
}

interface CommandSurroundings {
  readonly props: Pick<BoardCore['props'], 'board' | 'incognito' | 'mayComment' | 'mayStartRound'>;
  readonly state: { readonly sessionState: Now<Pick<SessionState, 'connection'> | null> };
  readonly phase: { readonly mayEdit: Now<boolean> };
  readonly objects: { readonly selected: Now<readonly unknown[]> };
  readonly movable: { readonly movable: Now<readonly unknown[]> };
  readonly arranging: {
    readonly right: Now<Right>;
    readonly arranging: { readonly canArrange: Now<boolean> };
  };
  readonly connecting: {
    readonly connecting: { readonly canConnect: Now<boolean>; readonly canFollow: Now<boolean> };
  };
  readonly tellers: { readonly otherPointers: { readonly areShown: Now<boolean> } };
  readonly actions: {
    readonly objectActions: {
      readonly offered: Now<CommandContext['offered']>;
      readonly idle: Now<CommandContext['idle']>;
    };
  };
}

/** What the commands of the board depend on. */
export function useBoardCommands(core: CommandSurroundings): BoardCommandsPart {
  const { props } = core;
  const commandContext = computed<CommandContext>(() => ({
    mayEdit: core.phase.mayEdit.value,
    mayComment: props.mayComment,
    mayExport:
      !isOutOfReach(core.state.sessionState.value) &&
      isExportOffered(core.arranging.right.value, props.board),
    canPoint: props.incognito === null,
    hasSelection: core.objects.selected.value.length > 0,
    hasMovable: core.movable.movable.value.length > 0,
    canConnect: core.connecting.connecting.canConnect.value,
    canFollow: core.connecting.connecting.canFollow.value,
    canArrange: core.arranging.arranging.canArrange.value,
    canStartRound: props.mayStartRound,
    showsPointers: core.tellers.otherPointers.areShown.value,
    offered: core.actions.objectActions.offered.value,
    idle: core.actions.objectActions.idle.value,
  }));

  return { commandContext };
}
