import { can, type Id, type Right } from '@zukumi/model';
import type { VoteInfo } from '@zukumi/model/service';
import { announce } from '~/announce/announcer';
import type { WorkshopMessage } from '~/connection/session-contract';
import { isLinkGuest } from '~/joining/link-guest';
import { showNotice } from '~/notice/notices';
import { ownHabits } from '~/session/habits';
import { useWorkshopProblemText } from '~/workshop/use-attempt';
import type { Workshop } from '~/workshop/use-workshop';
import { hasSeenResult, rememberSeenResult } from './seen-result';
import { useVoting, type Voting } from './use-voting';

/** Long enough to talk about a result, afterwards it is found in the menu. */
const resultTime = 30 * 60_000;

interface VoterRights {
  readonly right: Readonly<Ref<Right>>;
  readonly isVisit: Readonly<Ref<boolean>>;
}

interface ShownVote {
  readonly shownVote: Readonly<Ref<VoteInfo | null>>;
  hideResult: () => void;
}

/** The votes of the open board: who may take part, what is said and what is in view. */
export function useBoardVoting(
  board: Id,
  { state, clock }: Pick<Workshop, 'state' | 'clock'>,
  { right, isVisit }: VoterRights,
): ShownVote & { readonly voting: Voting; receive: (message: WorkshopMessage) => void } {
  const explain = useWorkshopProblemText();
  const vote = computed(() => state.value?.vote ?? null);
  /** The server knows as well which guests take part. */
  const mayVote = computed(
    () =>
      can(right.value, 'vote') &&
      !isVisit.value &&
      (!isLinkGuest.value || vote.value?.guestsMayVote === true),
  );
  const failed = (error: unknown): void => {
    showNotice({ text: explain(error) });
  };
  const voting = useVoting(board, vote, mayVote, failed);
  const shown = useShownVote(vote, clock);
  useSaidVote(voting);

  return {
    ...shown,
    voting,
    receive: (message) => {
      if (message.type === 'vote_progress') voting.progressed(message.vote, message);
      if (message.type === 'connected' || message.type === 'own_votes_changed') {
        voting.reload().catch(failed);
      }
    },
  };
}

function useShownVote(
  vote: Readonly<Ref<VoteInfo | null>>,
  clock: Pick<Workshop['clock'], 'at'>,
): ShownVote {
  const hiddenResult = shallowRef<Id | null>(null);
  return {
    shownVote: computed(() => {
      if (vote.value === null || vote.value.result === null) return vote.value;
      const endedAt = Date.parse(vote.value.endsAt ?? '');
      const isFresh = clock.at(Date.now()) - endedAt < resultTime;
      const isPutAway =
        hiddenResult.value === vote.value.id || hasSeenResult(ownHabits, vote.value.id);
      return isFresh && !isPutAway ? vote.value : null;
    }),
    hideResult: () => {
      if (vote.value === null) return;
      hiddenResult.value = vote.value.id;
      rememberSeenResult(ownHabits, vote.value.id);
    },
  };
}

/** Says when a vote begins and ends. */
function useSaidVote({ vote, isOpen }: Pick<Voting, 'vote' | 'isOpen'>): void {
  const text = useText();
  watch(
    () => (isOpen.value ? vote.value?.id : undefined),
    (id, before) => {
      if (id !== undefined) {
        announce(text('vote.said.started', { question: vote.value?.question ?? '' }));
      } else if (before !== undefined && vote.value?.id === before) announce(text('vote.ended'));
    },
  );
}
