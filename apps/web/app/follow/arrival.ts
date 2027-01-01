import type { Id, Rect } from '@zukumi/model';
import type { WorkshopState } from '@zukumi/model/service';
import { computed, onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import type { BoardHandle, GatheringPorts } from './gathering';
import type { Followable } from './use-following';

/** Later than that, a jump to the moderator would come as a surprise. */
const patience = 2_000;

export interface Place extends Followable {
  readonly account: Id;
}

/** With several tabs open, the one that shows something counts. */
export function placeOf(places: readonly Place[], person: Id): Place | undefined {
  const own = places.filter(({ account }) => account === person);
  return own.find(({ view }) => view !== null) ?? own[0];
}

/** Brings whoever opens the board to where the others are. */
export function useArrival(
  others: Readonly<Ref<readonly Place[]>>,
  { isLinked, own, board }: Pick<GatheringPorts, 'isLinked' | 'own' | 'board'>,
): {
  readonly isWaiting: Readonly<Ref<boolean>>;
  stopWaiting: () => void;
  arrive: (state: WorkshopState) => void;
} {
  const hasArrived = shallowRef(false);
  const { awaited, wait, giveUp } = useAwaited();
  const atRest = (): BoardHandle | null => (board()?.isBusy() === false ? board() : null);

  /** People on another instance only become known a moment after the workshop. */
  function startWith(person: Id | null): void {
    if (person === null) return;
    const view = placeOf(others.value, person)?.view ?? null;
    if (view !== null) {
      giveUp();
      atRest()?.show(view);
    } else if (awaited.value === null) wait(person);
  }
  watch(
    others,
    () => {
      if (awaited.value !== null) startWith(awaited.value);
    },
    { flush: 'sync' },
  );

  return {
    isWaiting: computed(() => !hasArrived.value || awaited.value !== null),
    /** Also before the first state, whoever has moved the view already stays there. */
    stopWaiting: () => {
      hasArrived.value = true;
      giveUp();
    },
    arrive: (state) => {
      if (hasArrived.value) {
        // Where a former moderator is no longer counts.
        if (awaited.value !== null && guideIn(state) !== awaited.value) giveUp();
        return;
      }
      hasArrived.value = true;
      if (isLinked || state.moderator?.person.id === own()) return;
      const area = workplaceIn(state, board());
      if (area === null) startWith(guideIn(state));
      else atRest()?.showArea(area);
    },
  };
}

/** The moderator, as long as nobody has told yet where they are. */
function useAwaited(): {
  readonly awaited: Readonly<Ref<Id | null>>;
  wait: (person: Id) => void;
  giveUp: () => void;
} {
  const awaited = shallowRef<Id | null>(null);
  let givingUp: ReturnType<typeof setTimeout> | undefined;

  function giveUp(): void {
    clearTimeout(givingUp);
    awaited.value = null;
  }
  onScopeDispose(giveUp);

  return {
    awaited,
    wait: (person) => {
      awaited.value = person;
      givingUp = setTimeout(giveUp, patience);
    },
    giveUp,
  };
}

/** Who shows the way, `null` for nobody. A slide is already on its way. */
function guideIn({ moderator, presentation }: WorkshopState): Id | null {
  if (moderator === null || moderator.isAway || presentation !== null) return null;
  return moderator.person.id;
}

/** The area of the round, or the frame of the step. A round on the whole board has no place. */
function workplaceIn({ agenda, round }: WorkshopState, board: BoardHandle | null): Rect | null {
  if (round !== null && round.area.type !== 'board') return round.area.rect;
  const frame = agenda.steps.find(({ id }) => id === agenda.current)?.frame ?? null;
  return frame === null ? null : (board?.areaOf(frame) ?? null);
}
