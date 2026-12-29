import { announce } from '~/announce/announcer';
import { isHoldingBack } from '~/connection/saved-objects';
import { dismissNotice, showNotice } from '~/notice/notices';
import { offlineText } from '~/saving/offline-text';
import type { BoardCore } from './core';

/** Tools that a phase brings with it. */
export function useBoardPhaseTools(core: BoardCore): void {
  const { props } = core;

  /** In a phase for writing the note is chosen and stays it. Nobody is interrupted for that. */
  watch(
    () => (props.leadsRound ? undefined : props.phaseTools?.join()),
    (_now, before) => {
      if (
        before?.split(',').includes('note') === true &&
        props.phaseTools?.includes('note') !== true
      )
        core.pointing.letGoOfNote();
      if (!props.leadsRound && props.phaseTools !== null) takePhaseTool(props.phaseTools);
    },
  );

  function takePhaseTool(tools: readonly string[]): void {
    const state = core.state.engineState.value;
    if (state === null || !core.phase.mayEdit.value) return;
    if (core.writing.writing.object.value !== null || state.gesture !== 'none') return;
    if (tools.includes('note')) core.tools.chooseTool('note', true);
    else if (!tools.includes(state.tool)) core.tools.chooseTool('select');
  }
}

/** Tells about the connection. */
export function useBoardTroubles(core: BoardCore): void {
  watch(
    () => core.state.sessionState.value?.status,
    (status) => {
      if (status === 'offline') {
        announce(
          offlineText(core.tellers.text, core.state.sessionState.value?.waitingObjects ?? 0),
        );
      }
    },
  );
  watch(
    () => core.state.sessionState.value?.unreadable ?? 0,
    (count, before) => {
      if (count > before) announce(core.tellers.text('saving.unreadable', { count }));
    },
  );
  const troubles = computed(() => {
    const state = core.state.sessionState.value;
    return (
      (state?.keptTexts.length ?? 0) +
      (state?.overruled.length ?? 0) +
      (state?.undecided.length ?? 0) +
      (state?.lateNotes.length ?? 0)
    );
  });
  let holdingBackNotice = 0;

  watch(isHoldingBack, (isLong) => {
    if (isLong) holdingBackNotice = showNotice({ text: core.tellers.text('saving.holdingBack') });
    else dismissNotice(holdingBackNotice);
  });

  watch(troubles, (count, before) => {
    if (count > before) announce(core.tellers.text('saving.attention'));
    if (count === 0) core.models.isUnsavedOpen.value = false;
  });
}
