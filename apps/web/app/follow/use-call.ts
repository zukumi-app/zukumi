import type { Id } from '@zukumi/model';
import type { BoardView, PersonRef, Summons } from '@zukumi/model/service';
import { shallowRef, type Ref } from 'vue';

export interface CallPorts {
  own: () => Id | null;
  /** `null` until there is a first picture. */
  view: () => BoardView | null;
  show: (view: BoardView) => void;
  /** Whether the person is typing or dragging at this very moment. */
  isActing: () => boolean;
  /** Everybody has got the own call. */
  called: () => void;
  /** The view is with the group now, and can go back to where it was. */
  moved: (by: PersonRef, back: () => void) => void;
}

/** Brings everybody to one place at once. Only whoever is in the middle of something decides. */
export function useCall({ own, view, show, isActing, called, moved }: CallPorts): {
  /** Who has called while the person was busy. */
  missed: Readonly<Ref<PersonRef | null>>;
  receive: (summons: Summons) => void;
  join: () => void;
  stay: () => void;
} {
  const missed = shallowRef<PersonRef | null>(null);
  let latest: BoardView | null = null;
  let before: BoardView | null = null;

  function join(): void {
    missed.value = null;
    if (latest !== null) show(latest);
  }

  return {
    missed,
    receive: ({ by, view: there }) => {
      if (by.id === own()) {
        called();
        return;
      }
      const here = view();
      // Called again while still with the group, the way back leads to where it all began.
      if (latest === null || here === null || !isSame(here, latest)) before = here;
      latest = there;
      if (isActing()) {
        missed.value = by;
        return;
      }
      join();
      const place = before;
      moved(by, () => {
        if (place !== null) show(place);
      });
    },
    join,
    stay: () => {
      missed.value = null;
    },
  };
}

function isSame(a: BoardView, b: BoardView): boolean {
  return a.zoom === b.zoom && a.center.x === b.center.x && a.center.y === b.center.y;
}
