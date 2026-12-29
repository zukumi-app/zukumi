import type { Id, Right } from '@zukumi/model';
import type { Incognito, PersonRef, VoteInfo } from '@zukumi/model/service';
import { linkedObject } from '~/board/opening';
import { linkedComment } from '~/comments/comment-link';
import type { SessionState, WorkshopMessage } from '~/connection/session-contract';
import { useGathering, type BoardHandle, type Gathering } from '~/follow/gathering';
import { useStopOnInput } from '~/follow/stop-on-input';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { useBoardRound, type BoardRound } from '~/rounds/use-board-round';
import { useIncognito } from '~/rounds/use-incognito';
import { currentMe } from '~/session/session';
import { useBoardVoting } from '~/votes/board-voting';
import type { Voting } from '~/votes/use-voting';
import { powersOf, type Powers } from './control';
import { useAttempt } from './use-attempt';
import { useWorkshop, type Workshop } from './use-workshop';

/** What the workshop needs from the page. */
export interface BoardWorkshopPorts {
  readonly session: Readonly<Ref<Pick<SessionState, 'people'> | null>>;
  readonly right: Readonly<Ref<Right>>;
  readonly isVisit: Readonly<Ref<boolean>>;
  readonly handle: Readonly<Ref<BoardHandle | null>>;
}

export interface BoardWorkshop {
  readonly workshop: Workshop;
  readonly powers: Readonly<Ref<Powers>>;
  readonly gathering: Gathering;
  readonly round: BoardRound;
  readonly incognito: Readonly<Ref<Incognito | null>>;
  receive: (message: WorkshopMessage) => void;
  readonly voting: Voting;
  /** The open vote, or one that has just been closed until the person has seen enough. */
  readonly shownVote: Readonly<Ref<VoteInfo | null>>;
  hideResult: () => void;
}

/** Joins the workshop and the views of the others with the open board. */
export function useBoardWorkshop(board: Id, ports: BoardWorkshopPorts): BoardWorkshop {
  const workshop = useWorkshop(board, () => ports.handle.value?.view()?.center ?? null);
  const incognito = useIncognito(workshop.state, workshop.clock);
  const gathering = useBoardGathering(ports, incognito);
  const round = useBoardRound(board, workshop);
  const powers = usePowers(ports, workshop);
  const votes = useBoardVoting(board, workshop, ports);
  useStopOnInput(gathering);
  const askToHandOn = useWish(workshop);

  return {
    workshop,
    powers,
    gathering,
    round,
    incognito,
    receive: (message) => {
      if (message.type === 'connected') workshop.connected(message.serverTime);
      if (message.type === 'workshop') {
        workshop.receive(message.state);
        gathering.arrive(message.state);
      }
      if (message.type === 'summoned') gathering.summoned(message);
      if (message.type === 'moderation_requested') askToHandOn(message.by);
      round.receive(message);
      votes.receive(message);
    },
    voting: votes.voting,
    shownVote: votes.shownVote,
    hideResult: votes.hideResult,
  };
}

function useBoardGathering(
  { session, handle }: BoardWorkshopPorts,
  incognito: Readonly<Ref<Incognito | null>>,
): Gathering {
  const text = useText();
  const personName = usePersonName();
  const { hash } = useRoute();
  const gathering = useGathering({
    isLinked: linkedObject(hash) !== null || linkedComment(hash) !== null,
    people: computed(() => session.value?.people ?? []),
    own: () => currentMe.value?.person.id ?? null,
    board: () => handle.value,
    called: () => {
      showNotice({ text: text('follow.called') });
    },
    moved: (by, back) => {
      showNotice({
        text: text('follow.summoned', { name: personName(by) }),
        action: { label: text('follow.back'), run: back },
      });
    },
  });
  watch(incognito, (now, before) => {
    if (now !== null && before !== null) return;
    // Whoever follows somebody stops where they are.
    if (now !== null) gathering.stop();
    showNotice({ text: text(now === null ? 'rounds.ended' : 'rounds.placesHidden') });
  });
  return gathering;
}

function usePowers(
  { right, isVisit }: BoardWorkshopPorts,
  { state }: Workshop,
): Readonly<Ref<Powers>> {
  return computed(() =>
    state.value === null || currentMe.value === null
      ? { mayModerate: false, mayControl: false }
      : powersOf(state.value, currentMe.value, { right: right.value, isVisit: isVisit.value }),
  );
}

/** Tells the moderator that somebody would like to take over. */
function useWish(workshop: Workshop): (by: PersonRef) => void {
  const text = useText();
  const personName = usePersonName();
  const { attempt } = useAttempt();
  return (by) => {
    showNotice({
      text: text('workshop.moderator.wish', { name: personName(by) }),
      action: {
        label: text('workshop.moderator.handOn'),
        run: () => void attempt(() => workshop.chooseModerator(by.id)),
      },
    });
  };
}
