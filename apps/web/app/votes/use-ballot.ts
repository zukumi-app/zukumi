import type { Badge, EngineState } from '@zukumi/engine';
import type { BoardObject, Id, Rect } from '@zukumi/model';
import { isVotable, type OwnVotes } from '@zukumi/model/service';
import { announce } from '~/announce/announcer';
import { failureCode } from '~/api/request';
import { showNotice } from '~/notice/notices';
import { useWorkshopProblemText } from '~/workshop/use-attempt';
import { refusalsFor, votesFor, type Refusal, type Refusals } from './own-votes';
import type { Voting } from './use-voting';

export interface BallotOptions {
  readonly voting: Pick<Voting, 'vote' | 'own' | 'give'>;
  /** Whether the numbers of the closed vote are on the board. */
  readonly isResultShown: () => boolean;
  readonly engineState: Readonly<Ref<EngineState | null>>;
  /** Follows the document. */
  readonly get: (id: Id) => BoardObject | undefined;
  readonly isWriting: () => boolean;
}

export interface Ballot {
  /** Also what has left the frame of the vote, as long as the person has votes there. */
  canGetVotes: (id: Id) => boolean;
  /** What the person cannot do with the votes for an object, by default the one with the buttons. */
  refusals: (object?: Id | null) => Refusals;
  /** Votes people see at the objects. */
  readonly counts: Readonly<Ref<ReadonlyMap<Id, number>>>;
  /** Where the buttons belong, `null` while they would be in the way. */
  readonly bounds: Readonly<Ref<Rect | null>>;
  readonly given: Readonly<Ref<number>>;
  readonly badges: Readonly<Ref<readonly Badge[]>>;
  give: (change: 1 | -1, object?: Id | null) => Promise<void>;
  /** Plus and minus act on the object with the focus. Answers whether the key was meant for it. */
  press: (event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>) => boolean;
  /** What the votes add to the description of an object. */
  describe: (name: string, object: Id) => string;
}

/** Voting on the board: which object it is about, and the votes people see at the objects. */
export function useBallot(options: BallotOptions): Ballot {
  const { voting, get } = options;
  const { own, vote } = voting;
  const canGetMore = (id: Id): boolean => isVotable({ get }, id, vote.value?.frame ?? null);
  const canGetVotes = (id: Id): boolean =>
    own.value !== null && get(id) !== undefined && (canGetMore(id) || votesFor(own.value, id) > 0);
  const { target, bounds } = useTarget(options, canGetVotes);
  const refusals: Ballot['refusals'] = (object = target.value) => {
    if (own.value === null || vote.value === null || object === null) {
      return { give: null, take: null };
    }
    const usual = refusalsFor(own.value, object, vote.value);
    return canGetMore(object) ? usual : { ...usual, give: 'object_full' };
  };
  const { badges, counts, describe } = useBadges(options);
  const giveTo = useGiving(voting, canGetMore);

  const give: Ballot['give'] = async (change, object = target.value) => {
    if (object !== null && canGetVotes(object)) await giveTo(object, change);
  };

  return {
    canGetVotes,
    refusals,
    counts,
    bounds,
    given: computed(() =>
      own.value === null || target.value === null ? 0 : votesFor(own.value, target.value),
    ),
    badges,
    give,
    press: ({ key, ctrlKey, metaKey, altKey }) => {
      if (target.value === null || ctrlKey || metaKey || altKey) return false;
      if (key !== '+' && key !== '-') return false;
      void give(key === '+' ? 1 : -1);
      return true;
    },
    describe,
  };
}

function useTarget(
  { engineState, isWriting }: Pick<BallotOptions, 'engineState' | 'isWriting'>,
  canGetVotes: Ballot['canGetVotes'],
): { readonly target: Readonly<Ref<Id | null>>; readonly bounds: Ballot['bounds'] } {
  /** The object with the focus, else the only selected one. */
  const target = computed<Id | null>(() => {
    const state = engineState.value;
    const id = state?.focus ?? (state?.selection.length === 1 ? state.selection[0] : undefined);
    return id !== undefined && canGetVotes(id) ? id : null;
  });
  const bounds = computed<Rect | null>(() => {
    const state = engineState.value;
    if (target.value === null || state?.tool !== 'select' || state.gesture !== 'none') return null;
    return state.selection.length === 1 && !isWriting() ? state.selectionBounds : null;
  });
  return { target, bounds };
}

function useBadges({
  voting: { own, vote },
  isResultShown,
}: Pick<BallotOptions, 'voting' | 'isResultShown'>): Pick<
  Ballot,
  'badges' | 'counts' | 'describe'
> {
  const text = useText();
  const badges = computed<Badge[]>(() => {
    const isOwn = own.value !== null;
    const shown =
      own.value?.choices ?? (isResultShown() ? (vote.value?.result?.ranking ?? []) : []);
    return shown.map(({ object, votes }) => ({
      object,
      corner: 'right',
      text: String(votes),
      isStrong: isOwn,
    }));
  });
  const votesAt = computed(() => new Map(badges.value.map((badge) => [badge.object, badge])));
  return {
    badges,
    counts: computed(
      () => new Map(badges.value.map(({ object, text: votes }) => [object, Number(votes)])),
    ),
    describe: (name, object) => {
      const badge = votesAt.value.get(object);
      if (badge === undefined) return name;
      const count = Number(badge.text);
      return text(badge.isStrong ? 'vote.described.own' : 'vote.described.all', { name, count });
    },
  };
}

/** Gives a vote or takes one back, and says what has come of it, in the order of the presses. */
function useGiving(
  { own, vote, give }: BallotOptions['voting'],
  canGetMore: (object: Id) => boolean,
): (object: Id, change: 1 | -1) => Promise<void> {
  const text = useText();
  const explain = useWorkshopProblemText();

  function tell(answer: OwnVotes | Refusal | null, change: 1 | -1, asked: Id | undefined): void {
    if (answer === null) return;
    if (typeof answer === 'string') {
      // Only keys get here, and the button shows the reason as well.
      announce(text(`vote.refused.${answer}`));
      return;
    }
    const now = vote.value;
    // Ended on the way, so there is nothing left to give. The server has still counted this one.
    if (now === null || now.id !== asked || now.result !== null) {
      announce(text(change === 1 ? 'vote.said.givenAtEnd' : 'vote.said.takenAtEnd'));
      return;
    }
    if (own.value === null) return;
    // What is on the board can already include the next press.
    const values = { left: answer.left, total: now.perPerson };
    announce(text(change === 1 ? 'vote.said.given' : 'vote.said.taken', values));
  }

  function tellFailure(error: unknown, change: 1 | -1): void {
    // The object is gone, and its votes with it.
    if (failureCode(error) === 'not_found') return;
    const isLate = failureCode(error) === 'vote_over';
    const words = change === 1 ? 'vote.said.givenTooLate' : 'vote.said.takenTooLate';
    showNotice({ text: isLate ? text(words) : explain(error) });
  }

  async function attempt(object: Id, change: 1 | -1): Promise<() => void> {
    const asked = vote.value?.id;
    try {
      const isRefused = change === 1 && !canGetMore(object);
      const answer = isRefused ? 'object_full' : await give(object, change);
      return () => {
        tell(answer, change, asked);
      };
    } catch (error) {
      return () => {
        tellFailure(error, change);
      };
    }
  }

  let told: Promise<unknown> = Promise.resolve();
  return async (object, change) => {
    // A refusal is known at once, but the presses before it may still wait for the server.
    const turn = Promise.all([attempt(object, change), told]).then(([say]) => {
      say();
    });
    told = turn;
    await turn;
  };
}
