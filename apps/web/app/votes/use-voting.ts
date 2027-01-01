import type { Id } from '@zukumi/model';
import type { OwnVotes, VoteInfo, VoteStart } from '@zukumi/model/service';
import { computed, readonly, shallowRef, watch, type Ref, type ShallowRef } from 'vue';
import { withVote, type Refusal } from './own-votes';
import * as routes from './routes';

export interface VoteProgress {
  readonly done: number;
  readonly total: number;
}

/** The votes on the open board. All actions fail with the error of the request. */
export interface Voting {
  /** The open vote, or the last closed one. */
  readonly vote: Readonly<Ref<VoteInfo | null>>;
  readonly isOpen: Readonly<Ref<boolean>>;
  /** `null` without an open vote in which the person takes part. */
  readonly own: Readonly<Ref<OwnVotes | null>>;
  /** Known at once, while the own votes still load. */
  readonly takesPart: Readonly<Ref<boolean>>;
  readonly progress: Readonly<Ref<VoteProgress | null>>;
  start: (settings: VoteStart) => Promise<void>;
  close: () => Promise<void>;
  /**
   * Shown at once. Answers with the own votes as the server has counted them, or why nothing has
   * changed. `null` for somebody who does not take part.
   */
  give: (object: Id, change: 1 | -1) => Promise<OwnVotes | Refusal | null>;
  report: (isDone: boolean) => Promise<void>;
  /** The person has voted in another tab, or while this one had no connection. */
  reload: () => Promise<void>;
  /** Tells how many are done. Never who. */
  progressed: (vote: Id, progress: VoteProgress) => void;
}

export function useVoting(
  board: Id,
  vote: Readonly<Ref<VoteInfo | null>>,
  mayVote: Readonly<Ref<boolean>>,
  /** The own votes could not be loaded. */
  failed: (error: unknown) => void,
): Voting {
  const { progress, progressed } = useProgress(vote);
  /** The vote the person takes part in. */
  const current = computed(() =>
    vote.value?.result === null && mayVote.value ? vote.value.id : null,
  );
  const { own, reload, send } = useOwnVotes(board, current, failed);

  return {
    vote,
    isOpen: computed(() => vote.value?.result === null),
    own,
    takesPart: computed(() => current.value !== null),
    progress,
    progressed,
    reload,
    start: async (settings) => {
      await routes.startVote(board, settings);
    },
    close: async () => {
      if (vote.value !== null) await routes.closeVote(board, vote.value.id);
    },
    give: async (object, change) => {
      const rules = vote.value;
      if (own.value === null || rules === null) return null;
      const changed = withVote(own.value, object, change, rules);
      if (typeof changed === 'string') return changed;
      const choice = { votes: votesFor(changed, object), before: votesFor(own.value, object) };
      own.value = changed;
      return send(() => routes.giveVotes(board, rules.id, object, choice));
    },
    report: async (isDone) => {
      const id = current.value;
      if (own.value === null || id === null) return;
      own.value = { ...own.value, isDone };
      await send(() => routes.reportDone(board, id, isDone));
    },
  };
}

function votesFor({ choices }: OwnVotes, object: Id): number {
  return choices.find((choice) => choice.object === object)?.votes ?? 0;
}

function useProgress(
  vote: Readonly<Ref<VoteInfo | null>>,
): Pick<Voting, 'progress' | 'progressed'> {
  const progress = shallowRef<VoteProgress | null>(null);
  watch(
    () => vote.value?.id,
    () => {
      progress.value = null;
    },
  );
  return {
    progress: readonly(progress),
    progressed: (id, { done, total }) => {
      if (vote.value?.id === id) progress.value = { done, total };
    },
  };
}

/** One request after the other, so that quick presses arrive in their order. */
function createQueue(): <Answer>(request: () => Promise<Answer>) => Promise<Answer> {
  let last: Promise<unknown> = Promise.resolve();
  return (request) => {
    const turn = last.then(request);
    // Whoever has asked gets the error, the next request does not care.
    last = turn.catch(() => undefined);
    return turn;
  };
}

interface OwnBallot {
  readonly own: ShallowRef<OwnVotes | null>;
  reload: () => Promise<void>;
  /** Shows the answer unless something newer is on its way. */
  send: (request: () => Promise<OwnVotes>) => Promise<OwnVotes>;
}

/** The own votes as the person sees them, and the requests that change them. */
function useOwnVotes(
  board: Id,
  current: Readonly<Ref<Id | null>>,
  failed: (error: unknown) => void,
): OwnBallot {
  const own = shallowRef<OwnVotes | null>(null);
  const inOrder = createQueue();
  let waiting = 0;
  /** What the server has said last, without the votes on their way. */
  let known: OwnVotes | null = null;

  function take(answer: OwnVotes): void {
    known = answer;
    if (waiting === 0) own.value = answer;
  }

  async function reload(): Promise<void> {
    const id = current.value;
    if (id === null) return;
    const loaded = await routes.loadOwnVotes(board, id);
    if (current.value === id) take(loaded);
  }

  watch(
    current,
    (id) => {
      own.value = null;
      known = null;
      if (id !== null) reload().catch(failed);
    },
    { immediate: true },
  );

  return {
    own,
    reload,
    send: async (request) => {
      const id = current.value;
      waiting += 1;
      try {
        const answer = await inOrder(request);
        waiting -= 1;
        if (current.value === id) take(answer);
        return answer;
      } catch (error) {
        waiting -= 1;
        // Without an answer nothing may stay on the board that the server does not count.
        await reload().catch(() => {
          if (waiting === 0 && current.value === id) own.value = known;
        });
        throw error;
      }
    },
  };
}
