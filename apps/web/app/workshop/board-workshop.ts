import { can, type Id, type PersonRef, type Right } from '@zukumi/model';
import { announce } from '~/announce/announcer';
import { linkedObject } from '~/board/opening';
import { linkedComment } from '~/comments/comment-link';
import type { SessionState, WorkshopMessage } from '~/connection/board-session';
import { useGathering, type BoardHandle } from '~/follow/gathering';
import { isLinkGuest } from '~/joining/link-guest';
import { showNotice } from '~/notice/notices';
import { usePersonName } from '~/people/use-person-name';
import { useBoardRound } from '~/rounds/use-board-round';
import { useIncognito } from '~/rounds/use-incognito';
import { currentMe } from '~/session/session';
import { hasSeenResult, rememberSeenResult } from '~/votes/seen-result';
import { useVoting } from '~/votes/use-voting';
import { powersOf } from './control';
import { useAttempt, useWorkshopProblemText } from './use-attempt';
import { useWorkshop } from './use-workshop';

/** Long enough to talk about a result, afterwards it is found in the menu. */
const resultTime = 30 * 60_000;
const inputs = ['pointerdown', 'wheel', 'keydown'] as const;

/** Joins the workshop and the views of the others with the open board. */
export function useBoardWorkshop(
  board: Id,
  session: Readonly<Ref<SessionState | null>>,
  right: Readonly<Ref<Right>>,
  isVisit: Readonly<Ref<boolean>>,
  handle: Readonly<Ref<BoardHandle | null>>,
) {
  const text = useText();
  const personName = usePersonName();
  const { attempt } = useAttempt();
  const workshop = useWorkshop(board, () => handle.value?.view()?.center ?? null);
  const incognito = useIncognito(workshop.state, workshop.clock);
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
  // Whoever follows somebody stops where they are.
  watch(incognito, (isOn, before) => {
    if (isOn === null || before !== null) return;
    gathering.stop();
    showNotice({ text: text('rounds.placesHidden') });
  });
  const round = useBoardRound(board, workshop);
  const powers = computed(() =>
    workshop.state.value === null || currentMe.value === null
      ? { mayModerate: false, mayControl: false }
      : powersOf(workshop.state.value, currentMe.value, {
          right: right.value,
          isVisit: isVisit.value,
        }),
  );

  const vote = computed(() => workshop.state.value?.vote ?? null);
  /** The server knows as well which guests take part. */
  const mayVote = computed(
    () =>
      can(right.value, 'vote') &&
      !isVisit.value &&
      (!isLinkGuest.value || vote.value?.guestsMayVote === true),
  );
  const explain = useWorkshopProblemText();
  const voting = useVoting(board, vote, mayVote, (error) => {
    showNotice({ text: explain(error) });
  });
  const hiddenResult = shallowRef<Id | null>(null);
  /** The open vote, or one that has just been closed until the person has seen enough. */
  const shownVote = computed(() => {
    if (vote.value === null || vote.value.result === null) return vote.value;
    const endedAt = Date.parse(vote.value.endsAt ?? '');
    const isFresh = workshop.clock.at(Date.now()) - endedAt < resultTime;
    const isPutAway =
      hiddenResult.value === vote.value.id || hasSeenResult(localStorage, vote.value.id);
    return isFresh && !isPutAway ? vote.value : null;
  });
  watch(
    () => (voting.isOpen.value ? vote.value?.id : undefined),
    (id, before) => {
      if (id !== undefined) {
        announce(text('vote.said.started', { question: vote.value?.question ?? '' }));
      } else if (before !== undefined && vote.value?.id === before) announce(text('vote.ended'));
    },
  );

  function listen(isOn: boolean): void {
    for (const input of inputs) {
      if (isOn)
        globalThis.addEventListener(input, gathering.stop, { capture: true, passive: true });
      else globalThis.removeEventListener(input, gathering.stop, { capture: true });
    }
  }
  watch(gathering.isLed, listen);
  onBeforeUnmount(() => {
    listen(false);
  });

  function askToHandOn(by: PersonRef): void {
    showNotice({
      text: text('workshop.moderator.wish', { name: personName(by) }),
      action: {
        label: text('workshop.moderator.handOn'),
        run: () => void attempt(() => workshop.chooseModerator(by.id)),
      },
    });
  }

  function receive(message: WorkshopMessage): void {
    switch (message.type) {
      case 'connected':
        workshop.connected(message.serverTime);
        break;
      case 'workshop':
        workshop.receive(message.state);
        gathering.arrive(message.state);
        break;
      case 'summoned':
        gathering.summoned(message);
        break;
      case 'moderation_requested':
        askToHandOn(message.by);
        break;
      case 'round_progress':
      case 'own_hidden_notes':
        round.receive(message);
        break;
      case 'vote_progress':
        voting.progressed(message.vote, message);
        break;
      case 'own_votes_changed':
        voting.reload().catch((error: unknown) => {
          showNotice({ text: explain(error) });
        });
        break;
      case 'reactions_changed':
      case 'reports_changed':
      case 'withheld_changed':
        break;
    }
  }

  return {
    workshop,
    powers,
    gathering,
    round,
    incognito,
    receive,
    voting,
    shownVote,
    hideResult: () => {
      if (vote.value === null) return;
      hiddenResult.value = vote.value.id;
      rememberSeenResult(localStorage, vote.value.id);
    },
  };
}
