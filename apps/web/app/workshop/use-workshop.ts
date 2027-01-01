import type { Id, Point } from '@zukumi/model';
import type { AgendaStep, TimeChange, WorkshopPatch, WorkshopState } from '@zukumi/model/service';
import { shallowRef, type Ref } from 'vue';
import { failureCode, type FailureCode } from '../api/request';
import * as routes from './routes';
import { ServerClock } from './server-clock';

/** The workshop of the open board. All actions fail with the error of the request. */
export interface Workshop {
  /** `null` until loaded, and for good if the server offers none. */
  readonly state: Readonly<Ref<WorkshopState | null>>;
  readonly clock: ServerClock;
  load: () => Promise<void>;
  /** The clock of this device may have been set since the last connection. */
  connected: (serverTime: string) => void;
  /** Takes a state the server has sent, unless a newer one is known. */
  receive: (state: WorkshopState) => void;
  change: (patch: WorkshopPatch) => Promise<void>;
  startTimer: (durationMs: number) => Promise<void>;
  removeTimer: () => Promise<void>;
  changeTime: (change: TimeChange) => Promise<void>;
  saveAgenda: (steps: readonly AgendaStep[], version: number) => Promise<void>;
  startNextStep: (change: routes.StepChange) => Promise<void>;
  chooseModerator: (person: Id) => Promise<void>;
  /** Asks the moderator to hand the moderation on. */
  requestModeration: () => Promise<void>;
  finish: () => Promise<void>;
}

/** Failures that show that the state of the workshop has changed meanwhile. */
const outrun: ReadonlySet<FailureCode> = new Set<FailureCode>([
  'nothing_running',
  'somebody_presents',
  'step_changed',
  'version_mismatch',
  'vote_over',
  'vote_running',
  'forbidden',
]);

/** Knows the middle of what the person sees, `null` until there is a first picture. */
export function useWorkshop(board: Id, center: () => Point | null): Workshop {
  const current = shallowRef<WorkshopState | null>(null);
  const clock = new ServerClock();

  function receive(state: WorkshopState): void {
    clock.observe(state.serverTime, Date.now());
    if (current.value === null || state.version >= current.value.version) current.value = state;
  }

  async function load(): Promise<void> {
    try {
      receive(await routes.loadWorkshop(board));
    } catch (error) {
      if (failureCode(error) !== 'not_found') throw error;
    }
  }

  async function act(answer: Promise<WorkshopState>): Promise<void> {
    try {
      receive(await answer);
    } catch (error) {
      // Somebody else was faster, so the person should see what is going on now.
      if (outrun.has(failureCode(error))) await load();
      throw error;
    }
  }

  return {
    state: current,
    clock,
    load,
    connected: (serverTime) => {
      clock.reset();
      clock.observe(serverTime, Date.now());
    },
    receive,
    change: (patch) => act(routes.changeWorkshop(board, patch)),
    startTimer: (durationMs) => act(routes.startTimer(board, durationMs)),
    removeTimer: () => act(routes.removeTimer(board)),
    changeTime: (change) => act(routes.changeTime(board, change)),
    saveAgenda: (steps, version) => act(routes.saveAgenda(board, steps, version)),
    startNextStep: (change) => act(routes.startNextStep(board, change, center())),
    chooseModerator: (person) => act(routes.chooseModerator(board, person)),
    requestModeration: () => routes.requestModeration(board),
    finish: () => act(routes.finishWorkshop(board)),
  };
}
