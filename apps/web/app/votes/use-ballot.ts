import type { Badge, EngineState } from '@zukumi/engine';
import { isVotable, type BoardObject, type Id, type Rect } from '@zukumi/model';
import { announce } from '~/announce/announcer';
import { failureCode } from '~/api/request';
import { showNotice } from '~/notice/notices';
import { useWorkshopProblemText } from '~/workshop/use-attempt';
import { votesFor } from './own-votes';
import type { Voting } from './use-voting';

export interface BallotOptions {
  readonly voting: Voting;
  /** Whether the numbers of the closed vote are on the board. */
  readonly isResultShown: () => boolean;
  readonly engineState: Readonly<Ref<EngineState | null>>;
  /** Follows the document. */
  readonly get: (id: Id) => BoardObject | undefined;
  readonly isWriting: () => boolean;
}

/** Voting on the board: which object it is about, and the votes people see at the objects. */
export function useBallot({ voting, isResultShown, engineState, get, isWriting }: BallotOptions) {
  const text = useText();
  const explain = useWorkshopProblemText();
  const { own, vote } = voting;

  function canGetVotes(id: Id): boolean {
    return own.value !== null && isVotable({ get }, id, vote.value?.frame ?? null);
  }

  /** The object with the focus, else the only selected one. */
  const target = computed<Id | null>(() => {
    const state = engineState.value;
    const id = state?.focus ?? (state?.selection.length === 1 ? state.selection[0] : undefined);
    return id !== undefined && canGetVotes(id) ? id : null;
  });
  /** Where the buttons belong, `null` while they would be in the way. */
  const bounds = computed<Rect | null>(() => {
    const state = engineState.value;
    if (target.value === null || state?.tool !== 'select' || state.gesture !== 'none') return null;
    return state.selection.length === 1 && !isWriting() ? state.selectionBounds : null;
  });
  const given = computed(() =>
    own.value === null || target.value === null ? 0 : votesFor(own.value, target.value),
  );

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

  async function give(change: 1 | -1, object = target.value): Promise<void> {
    if (object === null || !canGetVotes(object)) return;
    const asked = vote.value?.id;
    try {
      const refusal = await voting.give(object, change);
      if (refusal !== null) {
        showNotice({ text: text(`vote.refused.${refusal}`) });
        return;
      }
      const now = vote.value;
      // Ended on the way, so there is nothing left to give. The server has still counted this one.
      if (now === null || now.id !== asked || now.result !== null) {
        announce(text(change === 1 ? 'vote.said.givenAtEnd' : 'vote.said.takenAtEnd'));
        return;
      }
      if (own.value === null) return;
      const values = { left: own.value.left, total: now.perPerson };
      announce(text(change === 1 ? 'vote.said.given' : 'vote.said.taken', values));
    } catch (error) {
      // The object is gone, and its votes with it.
      if (failureCode(error) === 'not_found') return;
      const isLate = failureCode(error) === 'vote_over';
      const words = change === 1 ? 'vote.said.givenTooLate' : 'vote.said.takenTooLate';
      showNotice({ text: isLate ? text(words) : explain(error) });
    }
  }

  return {
    canGetVotes,
    /** Votes people see at the objects. */
    counts: computed(() => new Map(badges.value.map(({ object, text }) => [object, Number(text)]))),
    bounds,
    given,
    badges,
    give,
    /** Plus and minus act on the object with the focus. Answers whether the key was meant for it. */
    press: ({ key, ctrlKey, metaKey, altKey }: KeyboardEvent): boolean => {
      if (target.value === null || ctrlKey || metaKey || altKey) return false;
      if (key !== '+' && key !== '-') return false;
      void give(key === '+' ? 1 : -1);
      return true;
    },
    /** What the votes add to the description of an object. */
    describe: (name: string, object: Id): string => {
      const badge = votesAt.value.get(object);
      if (badge === undefined) return name;
      const count = Number(badge.text);
      return text(badge.isStrong ? 'vote.described.own' : 'vote.described.all', { name, count });
    },
  };
}
