import type { AgendaStep } from '@zukumi/model/service';
import { shallowRef, type ShallowRef } from 'vue';
import { failureCode } from '../api/request';
import type { AgendaDraft } from './agenda';
import type { Workshop } from './use-workshop';

export interface OwnAgenda {
  readonly steps: ShallowRef<readonly AgendaStep[]>;
  /** Whether other steps have been saved since. Asked again, the own ones are meant to replace them. */
  readonly isOutdated: () => boolean;
  /** Fails with the error of the request. */
  readonly send: (version: number) => Promise<void>;
  /** `null` if everything is saved. */
  readonly unsaved: () => AgendaDraft | null;
}

function areSame(one: readonly AgendaStep[], other: readonly AgendaStep[]): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

/** The steps while somebody prepares them, and what they are based on. */
export function useAgendaDraft(
  { state, saveAgenda }: Pick<Workshop, 'state' | 'saveAgenda'>,
  draft: AgendaDraft | null,
): OwnAgenda {
  const saved = (): readonly AgendaStep[] => state.value?.agenda.steps ?? [];
  let basis = draft?.basis ?? saved();
  const steps = shallowRef(draft?.steps ?? basis);
  return {
    steps,
    isOutdated: () => {
      if (areSame(saved(), basis)) return false;
      basis = saved();
      return true;
    },
    send: async (version) => {
      const sent = steps.value;
      try {
        await saveAgenda(sent, version);
        basis = sent;
      } catch (error) {
        // Whoever saves again after reading that somebody else was faster wants the own steps.
        if (failureCode(error) === 'version_mismatch') basis = saved();
        throw error;
      }
    },
    unsaved: () => (areSame(steps.value, basis) ? null : { steps: steps.value, basis }),
  };
}
