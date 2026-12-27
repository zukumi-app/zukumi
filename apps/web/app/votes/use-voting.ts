import type { Id, OwnVotes, VoteInfo, VoteStart } from '@zukumi/model';
import { computed, readonly, shallowRef, watch, type Ref } from 'vue';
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
  start(settings: VoteStart): Promise<void>;
  close(): Promise<void>;
  /** Shown at once. Answers why nothing has changed, otherwise `null`. */
  give(object: Id, change: 1 | -1): Promise<Refusal | null>;
  report(isDone: boolean): Promise<void>;
  /** The person has voted in another tab. */
  reload(): Promise<void>;
  /** Tells how many are done. Never who. */
  progressed(vote: Id, progress: VoteProgress): void;
}

export function useVoting(
  board: Id,
  vote: Readonly<Ref<VoteInfo | null>>,
  mayVote: Readonly<Ref<boolean>>,
  /** The own votes could not be loaded. */
  failed: (error: unknown) => void,
): Voting {
  const own = shallowRef<OwnVotes | null>(null);
  const progress = shallowRef<VoteProgress | null>(null);
  const isOpen = computed(() => vote.value?.result === null);
  /** The vote the person takes part in. */
  const current = computed(() =>
    vote.value?.result === null && mayVote.value ? vote.value.id : null,
  );
  /** One request after the other, so that quick presses arrive in their order. */
  let last: Promise<unknown> = Promise.resolve();
  let waiting = 0;

  async function reload(): Promise<void> {
    const id = current.value;
    if (id === null) return;
    const loaded = await routes.loadOwnVotes(board, id);
    if (current.value === id && waiting === 0) own.value = loaded;
  }

  /** Shows the answer unless something newer is on its way. */
  async function send(request: () => Promise<OwnVotes>): Promise<void> {
    const id = current.value;
    waiting += 1;
    const turn = last.then(request);
    // Whoever has asked gets the error, the next request does not care.
    last = turn.catch(() => undefined);
    try {
      const answer = await turn;
      waiting -= 1;
      if (waiting === 0 && current.value === id) own.value = answer;
    } catch (error) {
      waiting -= 1;
      await reload();
      throw error;
    }
  }

  watch(
    () => vote.value?.id,
    () => {
      progress.value = null;
    },
  );
  watch(
    current,
    (id) => {
      own.value = null;
      if (id !== null) reload().catch(failed);
    },
    { immediate: true },
  );

  return {
    vote,
    isOpen,
    own: readonly(own) as Readonly<Ref<OwnVotes | null>>,
    takesPart: computed(() => current.value !== null),
    progress: readonly(progress),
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
      own.value = changed;
      const votes = changed.choices.find((choice) => choice.object === object)?.votes ?? 0;
      await send(() => routes.giveVotes(board, rules.id, object, votes));
      return null;
    },
    report: async (isDone) => {
      const id = current.value;
      if (own.value === null || id === null) return;
      own.value = { ...own.value, isDone };
      await send(() => routes.reportDone(board, id, isDone));
    },
    progressed: (id, counted) => {
      const { done, total } = counted;
      if (vote.value?.id === id) progress.value = { done, total };
    },
  };
}
