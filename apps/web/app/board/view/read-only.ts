import type { Engine } from '@zukumi/engine';
import type { SessionState } from '~/connection/session-contract';
import type { Now } from './types';

interface ReadOnlySurroundings {
  readonly phase: { readonly mayEdit: Now<boolean> };
  readonly state: { readonly sessionState: Now<Pick<SessionState, 'right'> | null> };
  readonly desk: {
    readonly session: object | null;
    readonly engine: Pick<Engine, 'update'>;
  } | null;
}

/** Closes the canvas while the person may not change anything on it. */
export function useReadOnly(core: ReadOnlySurroundings): void {
  // Another right alone opens the board as well, which the full screen or a workshop may not allow.
  watch(
    [() => core.phase.mayEdit.value, () => core.state.sessionState.value?.right],
    ([mayEdit]) => {
      // Until the board is there, nobody can change it.
      if (core.desk !== null && core.desk.session !== null)
        core.desk.engine.update({ readOnly: !mayEdit });
    },
  );
}
