import type { Id, PresentPerson, Rect } from '@zukumi/model';
import type { BoardView, PersonRef, Summons, WorkshopState } from '@zukumi/model/service';
import { computed, type Ref } from 'vue';
import { placeOf, useArrival, type Place } from './arrival';
import { useCall, type CallPorts } from './use-call';
import { useFollowing, type Followable } from './use-following';

/** What the page needs from the open board. */
export interface BoardHandle {
  /** `null` until there is a first picture. */
  view: () => BoardView | null;
  show: (view: BoardView) => void;
  showArea: (area: Rect) => void;
  /** `null` for an object that is gone. */
  areaOf: (object: Id) => Rect | null;
  /** Whether the person is writing or dragging. */
  isBusy: () => boolean;
  /** Whether the person is typing, dragging or moving the view at this very moment. */
  isActing: () => boolean;
  summon: (view: BoardView) => void;
  /** In the order people have given them. */
  frames: () => readonly { readonly id: Id; readonly name: string }[];
  /** `null` for an object that is gone. */
  nameOf: (object: Id) => string | null;
  /** Selects the object and brings it into view. */
  showObject: (object: Id) => void;
}

export interface GatheringPorts extends Pick<CallPorts, 'own' | 'called' | 'moved'> {
  readonly people: Readonly<Ref<readonly PresentPerson[]>>;
  /** The address has led the person to a place of its own. */
  readonly isLinked: boolean;
  board: () => BoardHandle | null;
}

export interface Gathering {
  readonly followed: Readonly<Ref<Followable | null>>;
  /** Whether somebody else may still move the view. Any own input has to stop that. */
  readonly isLed: Readonly<Ref<boolean>>;
  stop: () => void;
  follow: (person: PersonRef) => void;
  /** Who has called while the person was busy. */
  readonly missed: Readonly<Ref<PersonRef | null>>;
  stay: () => void;
  join: () => void;
  summon: () => void;
  /** The server tells everybody, also whoever has asked for it. */
  summoned: (summons: Summons) => void;
  /**
   * Whoever comes later starts where everybody works, else where the moderator is. A link goes
   * first. Once, nobody is moved again after that.
   */
  arrive: (state: WorkshopState) => void;
}

/** Everything that brings the views of several people together. */
export function useGathering(ports: GatheringPorts): Gathering {
  const { people, own, board, called, moved } = ports;
  const show = (view: BoardView): void => {
    board()?.show(view);
  };
  const others = computed(() =>
    people.value.map(({ connection, account, name, label, presence }): Place => ({
      connection,
      account,
      name,
      label,
      view: presence.view ?? null,
    })),
  );
  const following = useFollowing(others, { view: () => board()?.view() ?? null, show });
  const arrival = useArrival(others, ports);
  const stop = (): void => {
    arrival.stopWaiting();
    following.stop();
  };
  const call = useCall({
    own,
    view: () => board()?.view() ?? null,
    show: (view) => {
      stop();
      show(view);
    },
    isActing: () => board()?.isActing() ?? false,
    called,
    moved,
  });

  return {
    followed: following.followed,
    isLed: computed(() => following.followed.value !== null || arrival.isWaiting.value),
    stop,
    follow: ({ id }) => {
      const place = placeOf(others.value, id);
      if (place !== undefined) following.follow(place.connection);
    },
    missed: call.missed,
    stay: call.stay,
    join: call.join,
    summon: () => {
      const view = board()?.view() ?? null;
      if (view !== null) board()?.summon(view);
    },
    summoned: call.receive,
    arrive: arrival.arrive,
  };
}
