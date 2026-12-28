import type { Id } from '@zukumi/model';
import type { Phase } from '@zukumi/model/service';
import { computed, watch, type ComputedRef } from 'vue';
import type { RoundMoment } from './round-moment';

export interface RoundWritingPorts {
  moment: () => RoundMoment | null;
  /** Whether the person leads the round and therefore needs their hands free. */
  leads: () => boolean;
  hasRight: () => boolean;
  own: () => Id | null;
  /** Goes on in a new note, if the person is writing in an open one. */
  moveOn: (own: Id) => void;
  /** Whether the person is doing something else right now. */
  isBusy: () => boolean;
  chooseNote: () => void;
  /** Takes the note tool away again, unless the person has chosen another one meanwhile. */
  letGoOfNote: () => void;
}

/** What a round changes for a person who is working on the board. */
export function useRoundWriting(ports: RoundWritingPorts): { mayEdit: ComputedRef<boolean> } {
  const phase = computed<Phase | null>(() => ports.moment()?.phase ?? null);

  let hasChosen = false;

  watch(phase, (now, before) => {
    const isWriting = now === 'running' || now === 'countdown';
    if (hasChosen && !isWriting) {
      hasChosen = false;
      ports.letGoOfNote();
    }
    const own = ports.own();
    if (now !== 'running' || before === 'countdown' || own === null || !ports.hasRight()) return;
    ports.moveOn(own);
    // Every click writes a note until the reveal, without choosing the tool again.
    if (ports.leads() || ports.isBusy()) return;
    ports.chooseNote();
    hasChosen = true;
  });

  return {
    /** Between the last second and the reveal nobody can write any more. */
    mayEdit: computed(() => ports.hasRight() && phase.value !== 'revealing'),
  };
}
