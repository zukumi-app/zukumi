import type { Id, Phase, RoundInfo, RoundSettings, ServerMessage } from '@zukumi/model';
import { announce } from '~/announce/announcer';
import type { WorkshopMessage } from '~/connection/board-session';
import { useAttempt } from '~/workshop/use-attempt';
import type { Workshop } from '~/workshop/use-workshop';
import type { StoredHiddenNote } from './hidden-storage';
import * as routes from './routes';
import { useRound } from './use-round';

export type RoundProgress = Extract<ServerMessage, { type: 'round_progress' }>;

/** The round of the open board: how it stands and what the person can do about it. */
export function useBoardRound(board: Id, workshop: Workshop) {
  const text = useText();
  const { isBusy, attempt } = useAttempt();
  const progress = shallowRef<RoundProgress | null>(null);
  const isDone = shallowRef(false);
  const moment = useRound(workshop.state, workshop.clock, tell);
  const current = computed(() => moment.value?.round.id ?? null);

  /** The last round, until the moderator has decided what comes next. */
  const ended = shallowRef<RoundInfo | null>(null);
  watch(moment, (now, before) => {
    if (now !== null) ended.value = null;
    else if (before?.phase === 'revealing') ended.value = before.round;
  });

  watch(current, () => {
    progress.value = null;
    isDone.value = false;
  });

  /** Whoever opens the board during a round reads about it in the strip. */
  function tell(phase: Phase | null, before: Phase | null): void {
    if (phase === 'announced') announce(text('rounds.said.announced'));
    if (phase === 'running' && before === 'announced') announce(text('rounds.said.running'));
    if (phase === 'countdown') announce(text('rounds.said.countdown'));
    if (phase === null) announce(text('rounds.said.over'));
  }

  function receive(message: WorkshopMessage): void {
    if (message.type === 'round_progress') progress.value = message;
    if (message.type === 'own_hidden_notes') isDone.value = message.isDone;
  }

  async function start(settings: RoundSettings): Promise<void> {
    workshop.receive(await routes.startRound(board, settings));
  }

  function goOn(): void {
    const round = current.value;
    if (round === null) return;
    void attempt(async () => {
      workshop.receive(await routes.continueRound(board, round));
    });
  }

  function turnOff(incognito: Id): void {
    void attempt(async () => {
      workshop.receive(await routes.turnOffIncognito(board, incognito));
    });
  }

  function tellDone(done: boolean): void {
    const round = current.value;
    if (round === null) return;
    void attempt(async () => {
      await routes.tellDone(board, round, done);
      isDone.value = done;
    });
  }

  /** Says whether everybody sees the note now. */
  async function addLate({
    draft,
    addedAs,
  }: StoredHiddenNote): Promise<routes.LateOutcome | 'failed'> {
    let outcome: routes.LateOutcome | 'failed' = 'failed';
    await attempt(async () => {
      outcome = await routes.addLateNote(board, addedAs ?? crypto.randomUUID(), draft);
      if (outcome === 'too_late') announce(text('saving.cause.too_late'));
    });
    return outcome;
  }

  return {
    addLate,
    ended,
    moment,
    progress,
    isDone,
    isBusy,
    receive,
    start,
    goOn,
    turnOff,
    tellDone,
  };
}
