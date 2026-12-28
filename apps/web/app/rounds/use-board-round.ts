import type { Id, ServerMessage } from '@zukumi/model';
import type { Phase, RoundInfo, RoundSettings, WorkshopState } from '@zukumi/model/service';
import { announce } from '~/announce/announcer';
import type { WorkshopMessage } from '~/connection/session-contract';
import { useAttempt } from '~/workshop/use-attempt';
import type { Workshop } from '~/workshop/use-workshop';
import type { StoredHiddenNote } from './hidden-storage';
import type { RoundMoment } from './round-moment';
import * as routes from './routes';
import { useRound } from './use-round';

type LateResult = routes.LateOutcome | 'failed';
export type RoundProgress = Extract<ServerMessage, { type: 'round_progress' }>;

export interface BoardRound {
  /** Says whether everybody sees the note now. A second click meanwhile adds nothing. */
  addLate: (note: StoredHiddenNote) => Promise<LateResult>;
  /** The last round, until the moderator has decided what comes next. */
  readonly ended: Readonly<Ref<RoundInfo | null>>;
  readonly moment: Readonly<Ref<RoundMoment | null>>;
  readonly progress: Readonly<Ref<RoundProgress | null>>;
  readonly isDone: Readonly<Ref<boolean>>;
  readonly isBusy: Readonly<Ref<boolean>>;
  receive: (message: WorkshopMessage) => void;
  start: (settings: RoundSettings) => Promise<void>;
  goOn: () => void;
  turnOff: (incognito: Id) => void;
  tellDone: (done: boolean) => void;
}

/** The round of the open board: how it stands and what the person can do about it. */
export function useBoardRound(
  board: Id,
  workshop: Pick<Workshop, 'state' | 'clock' | 'receive'>,
): BoardRound {
  const { isBusy, attempt, attemptBeside } = useAttempt();
  const moment = useRound(workshop.state, workshop.clock, useSaidPhase());
  const current = computed(() => moment.value?.round.id ?? null);
  const ended = useEndedRound(moment);
  const progress = shallowRef<RoundProgress | null>(null);
  const isDone = shallowRef(false);
  watch(current, () => {
    progress.value = null;
    isDone.value = false;
  });

  /** Runs one request at a time and shows the state it answers with. */
  function change(request: () => Promise<WorkshopState>): void {
    void attempt(async () => {
      workshop.receive(await request());
    });
  }

  return {
    addLate: useLateNotes(board, attemptBeside),
    ended,
    moment,
    progress,
    isDone,
    isBusy,
    receive: (message) => {
      if (message.type === 'round_progress') progress.value = message;
      if (message.type === 'own_hidden_notes') isDone.value = message.isDone;
    },
    start: async (settings) => {
      workshop.receive(await routes.startRound(board, settings));
    },
    goOn: () => {
      const round = current.value;
      if (round !== null) change(() => routes.continueRound(board, round));
    },
    turnOff: (incognito) => {
      change(() => routes.turnOffIncognito(board, incognito));
    },
    tellDone: (done) => {
      const round = current.value;
      if (round === null) return;
      void attempt(async () => {
        await routes.tellDone(board, round, done);
        // Meanwhile the next round may have begun.
        if (current.value === round) isDone.value = done;
      });
    },
  };
}

/** Whoever opens the board during a round reads about it in the strip. */
function useSaidPhase(): (phase: Phase | null, before: Phase | null) => void {
  const text = useText();
  return (phase, before) => {
    if (phase === 'announced') announce(text('rounds.said.announced'));
    if (phase === 'running' && before === 'announced') announce(text('rounds.said.running'));
    if (phase === 'countdown') announce(text('rounds.said.countdown'));
    if (phase === null) announce(text('rounds.said.over'));
  };
}

function useEndedRound(moment: Readonly<Ref<RoundMoment | null>>): Readonly<Ref<RoundInfo | null>> {
  const ended = shallowRef<RoundInfo | null>(null);
  watch(moment, (now, before) => {
    if (now !== null) ended.value = null;
    else if (before?.phase === 'revealing') ended.value = before.round;
  });
  return ended;
}

function useLateNotes(
  board: Id,
  attempt: ReturnType<typeof useAttempt>['attemptBeside'],
): BoardRound['addLate'] {
  const text = useText();
  /** On their way to the others. */
  const adding = new Set<Id>();
  return async ({ draft, addedAs }) => {
    let outcome: LateResult = 'failed';
    if (adding.has(draft.id)) return outcome;
    adding.add(draft.id);
    await attempt(async () => {
      outcome = await routes.addLateNote(board, addedAs ?? crypto.randomUUID(), draft);
      if (outcome === 'too_late') announce(text('saving.cause.too_late'));
    });
    adding.delete(draft.id);
    return outcome;
  };
}
