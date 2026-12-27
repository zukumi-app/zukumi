import type {
  BoardView,
  Id,
  PersonRef,
  PresentPerson,
  Rect,
  Summons,
  WorkshopState,
} from '@zukumi/model';
import { computed, onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import { useCall, type CallPorts } from './use-call';
import { useFollowing, type Followable } from './use-following';

/** Later than that, a jump to the moderator would come as a surprise. */
const patience = 2_000;

/** What the page needs from the open board. */
export interface BoardHandle {
  /** `null` until there is a first picture. */
  view(): BoardView | null;
  show(view: BoardView): void;
  showArea(area: Rect): void;
  /** `null` for an object that is gone. */
  areaOf(object: Id): Rect | null;
  /** Whether the person is writing or dragging. */
  isBusy(): boolean;
  /** Whether the person is typing, dragging or moving the view at this very moment. */
  isActing(): boolean;
  summon(view: BoardView): void;
  /** In the order people have given them. */
  frames(): readonly { readonly id: Id; readonly name: string }[];
  /** `null` for an object that is gone. */
  nameOf(object: Id): string | null;
  /** Selects the object and brings it into view. */
  showObject(object: Id): void;
}

interface Place extends Followable {
  readonly account: Id;
}

export interface GatheringPorts extends Pick<CallPorts, 'own' | 'called' | 'moved'> {
  readonly people: Readonly<Ref<readonly PresentPerson[]>>;
  /** The address has led the person to a place of its own. */
  readonly isLinked: boolean;
  board(): BoardHandle | null;
}

/** Everything that brings the views of several people together. */
export function useGathering({ people, isLinked, own, board, called, moved }: GatheringPorts) {
  const show = (view: BoardView) => board()?.show(view);
  const others = computed(() =>
    people.value.map(({ connection, account, name, label, presence }): Place => ({
      connection,
      account,
      name,
      label,
      view: presence.view ?? null,
    })),
  );
  const following = useFollowing(others, show);
  const call = useCall({
    own,
    view: () => board()?.view() ?? null,
    show: (view) => {
      stopWaiting();
      following.stop();
      show(view);
    },
    isActing: () => board()?.isActing() ?? false,
    called,
    moved,
  });
  let hasArrived = false;
  /** The moderator, as long as nobody has told yet where they are. */
  const awaited = shallowRef<Id | null>(null);
  let givingUp: ReturnType<typeof setTimeout> | undefined;

  function stopWaiting(): void {
    clearTimeout(givingUp);
    awaited.value = null;
  }
  onScopeDispose(stopWaiting);

  /** People on another instance only become known a moment after the workshop. */
  function startWith(person: Id): void {
    const view = placeOf(person)?.view ?? null;
    if (view !== null) {
      stopWaiting();
      if (board()?.isBusy() === false) show(view);
    } else if (awaited.value === null) {
      awaited.value = person;
      givingUp = setTimeout(stopWaiting, patience);
    }
  }
  watch(
    others,
    () => {
      if (awaited.value !== null) startWith(awaited.value);
    },
    { flush: 'sync' },
  );

  /** With several tabs open, the one that shows something counts. */
  function placeOf(person: Id): Place | undefined {
    const places = others.value.filter(({ account }) => account === person);
    return places.find(({ view }) => view !== null) ?? places[0];
  }

  /** The area of the round, or the frame of the step. A round on the whole board has no place. */
  function workplaceIn({ agenda, round }: WorkshopState): Rect | null {
    if (round !== null && round.area.type !== 'board') return round.area.rect;
    const frame = agenda.steps.find(({ id }) => id === agenda.current)?.frame ?? null;
    return frame === null ? null : (board()?.areaOf(frame) ?? null);
  }

  return {
    followed: following.followed,
    /** Whether somebody else may still move the view. Any own input has to stop that. */
    isLed: computed(() => following.followed.value !== null || awaited.value !== null),
    stop: () => {
      stopWaiting();
      following.stop();
    },
    follow: ({ id }: PersonRef) => {
      const place = placeOf(id);
      if (place !== undefined) following.follow(place.connection);
    },
    missed: call.missed,
    stay: call.stay,
    join: call.join,
    summon: () => {
      const view = board()?.view() ?? null;
      if (view !== null) board()?.summon(view);
    },
    /** The server tells everybody, also whoever has asked for it. */
    summoned: (summons: Summons) => {
      call.receive(summons);
    },
    /**
     * Whoever comes later starts where everybody works, else where the moderator is. A link goes
     * first. Once, nobody is moved again after that.
     */
    arrive: (state: WorkshopState) => {
      if (hasArrived) return;
      hasArrived = true;
      const { moderator, presentation } = state;
      if (isLinked || moderator?.person.id === own()) return;
      const area = workplaceIn(state);
      if (area !== null) {
        if (board()?.isBusy() === false) board()?.showArea(area);
        return;
      }
      // A slide is already on its way.
      if (moderator === null || moderator.isAway || presentation !== null) return;
      startWith(moderator.person.id);
    },
  };
}
