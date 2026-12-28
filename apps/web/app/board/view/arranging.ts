import { can } from '@zukumi/model';
import { showNotice } from '~/notice/notices';
import { useArranging } from '~/notes/use-arranging';
import { useReactions } from '~/notes/use-reactions';
import { presentPersons } from '~/people/present';
import { currentMe } from '~/session/session';
import type { BoardCore } from './core';

export interface BoardArrangingPart {
  readonly right: ComputedRef<'none' | 'view' | 'comment' | 'edit' | 'full'>;
  readonly arranging: ReturnType<typeof useArranging>;
  readonly canReact: ComputedRef<boolean>;
  readonly presentPeople: ComputedRef<
    {
      readonly id: string;
      readonly name: string | null;
      readonly color:
        | 'ochre'
        | 'ocean'
        | 'violet'
        | 'green'
        | 'copper'
        | 'indigo'
        | 'berry'
        | 'olive'
        | 'umber'
        | 'slate'
        | 'plum'
        | 'graphite';
      readonly label: 'guest' | 'former_guest' | 'former_member' | null;
    }[]
  >;
  readonly reactions: ReturnType<typeof useReactions>;
}

/** Arranging notes, and who is here. */
export function useBoardArranging(core: BoardCore): BoardArrangingPart {
  const { props } = core;

  /** During a round new places would show who has written what. */
  const arranging = useArranging({
    board: () => core.desk,
    movable: core.movable.movable,
    mayEdit: () => core.phase.mayEdit.value && props.round === null,
  });
  const right = computed(() => core.state.sessionState.value?.right ?? props.board.right);
  const canReact = computed(() => can(right.value, 'react') && props.incognito === null);
  const reactions = useReactions(props.board.id, (error) => {
    showNotice({ text: core.tellers.problemText(error) });
  });

  /** Everybody who is here, the own person first. */
  const presentPeople = computed(() => {
    const own = currentMe.value?.person;
    if (own === undefined) return [];
    return [own, ...presentPersons(core.state.sessionState.value?.people ?? [], own.id)];
  });

  return { right, arranging, canReact, presentPeople, reactions };
}
