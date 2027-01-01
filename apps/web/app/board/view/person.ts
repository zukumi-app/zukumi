import { can } from '@zukumi/model';
import type { Level } from '@zukumi/model/service';
import { dismissTopic, showNotice } from '~/notice/notices';
import { isLinkGuest } from '~/joining/link-guest';
import { useOpenObjects } from '~/rounds/use-open-objects';
import { useRoundWriting } from '~/rounds/use-round-writing';
import { currentMe } from '~/session/session';
import { useReducedMotion } from '~/settings/motion';
import type { ToolDefaults } from '~/toolbar/templates';
import { useCutOff } from '~/connection/cut-off';
import { isFieldInUse, useEndNotice } from '~/connection/use-end-notice';
import type { FinalReason } from '~/connection/live-connection';
import type { BoardCore } from './core';

export interface BoardHabitsPart {
  readonly hasRight: ComputedRef<boolean>;
  readonly isWaiting: ComputedRef<boolean>;
  readonly level: ComputedRef<Level>;
  readonly mayProtect: ComputedRef<boolean>;
  readonly defaults: ComputedRef<ToolDefaults | null>;
  readonly isMotionReduced: ReturnType<typeof useReducedMotion>;
  readonly wheel: ComputedRef<'zoom' | 'pan'>;
  readonly notePaper: ComputedRef<'flat' | 'raised'>;
}

/** What the person has set up and may do here. */
export function useBoardHabits(core: BoardCore): BoardHabitsPart {
  const { props } = core;
  const defaults = computed(() => currentMe.value?.preferences.toolDefaults ?? null);
  const level = computed(() => currentMe.value?.preferences.level ?? 'simple');
  const wheel = computed(() => currentMe.value?.preferences.wheel ?? 'pan');
  const notePaper = computed(() => currentMe.value?.preferences.notePaper ?? 'flat');
  const isMotionReduced = useReducedMotion(() => currentMe.value?.preferences.motion ?? 'system');
  const mayProtect = computed(() =>
    can(core.state.sessionState.value?.right ?? props.board.right, 'protect'),
  );
  const hasRight = computed(() =>
    can(core.state.sessionState.value?.right ?? props.board.right, 'edit_objects'),
  );

  /** The administration on a visit writes no hidden notes. */
  const isWaiting = computed(() => props.board.isVisit && props.round !== null);

  return { hasRight, isWaiting, level, mayProtect, defaults, isMotionReduced, wheel, notePaper };
}

export interface BoardPhasePart {
  readonly mayEdit: ComputedRef<boolean>;
  readonly ended: ComputedRef<FinalReason | null>;
  /** Whether the message about it covers the board already. Until then the focus stays where it was. */
  readonly isEndShown: ComputedRef<boolean>;
  readonly endShown: () => void;
  readonly openObjects: ReturnType<typeof useOpenObjects>;
  readonly postpone: () => void;
}

/** What the present phase of a workshop allows. */
export function useBoardPhase(core: BoardCore): BoardPhasePart {
  const { props } = core;
  const { mayEdit: mayWrite } = useRoundWriting({
    moment: () => props.round,
    leads: () => props.leadsRound,
    hasRight: () => core.habits.hasRight.value && !core.habits.isWaiting.value,
    own: () => currentMe.value?.person.id ?? null,
    moveOn: (own) => {
      if (core.writing.writing.moveOn(own))
        showNotice({ text: core.tellers.text('rounds.openStays') });
    },
    isBusy: () => core.acting.isBusy() || core.state.engineState.value?.tool !== 'select',
    chooseNote: () => {
      core.tools.chooseTool('note', true);
    },
    letGoOfNote: () => {
      core.pointing.letGoOfNote();
    },
  });
  // Whoever shows the slides to others on the full screen changes nothing by mistake.
  const mayEdit = computed(() => mayWrite.value && !props.isFull);
  const openObjects = useOpenObjects({
    moment: () => props.round,
    tool: () => core.state.engineState.value?.tool ?? null,
    tell: () => {
      showNotice({ text: core.tellers.text('rounds.openObjects') });
    },
  });
  useCutOff(() => core.state.sessionState.value?.connection.type);
  const { ended, postpone } = useEndNotice(
    () => {
      const connection = core.state.sessionState.value?.connection;
      return connection?.type === 'ended' ? connection.reason : null;
    },
    () => isFieldInUse(document),
  );

  const hasMessage = shallowRef(false);
  const isEndShown = computed(() => ended.value !== null && hasMessage.value);
  function endShown(): void {
    hasMessage.value = true;
  }

  watch(ended, (reason) => {
    if (reason === null) hasMessage.value = false;
    // The session of a guest ends together with the access. Everybody else stays signed in.
    const isOver = reason === 'signed_out' || (reason === 'no_access' && isLinkGuest.value);
    // The end says more than the warning before it.
    if (isOver) dismissTopic('session');
  });

  return { mayEdit, ended, isEndShown, endShown, openObjects, postpone };
}
