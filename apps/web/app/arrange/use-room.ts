import type { EngineState, RoomSession, Engine } from '@zukumi/engine';
import { shallowRef, watch, type ShallowRef } from 'vue';

export type RoomAxis = 'x' | 'y';

/** What the bar for making room shows. */
export interface ChosenRoom {
  readonly axis: RoomAxis;
  readonly distance: number;
  /** Negative: how far a gap can be closed. */
  readonly least: number;
  readonly most: number;
  /** Objects that stay although they are in the way. */
  readonly held: number;
}

export interface RoomSurroundings {
  desk: () => { readonly engine: Pick<Engine, 'afterLoading' | 'makeRoom' | 'focus'> } | null;
  gesture: () => EngineState['gesture'];
}

/** Enough for another note beside the present ones. */
const usualDistance = 240;

export interface RoomChoice {
  /** Null while no room is being made this way. */
  chosen: Readonly<ShallowRef<ChosenRoom | null>>;
  start: () => void;
  turn: (axis: RoomAxis) => void;
  widen: (distance: number) => void;
  confirm: () => void;
  cancel: () => void;
}

/** Goes as far as possible, and answers how far that is. */
function shownAt(session: RoomSession, axis: RoomAxis, wanted: number): ChosenRoom {
  const { least, most, held } = session;
  const distance = Math.min(most, Math.max(least, wanted));
  session.widen(distance);
  return { axis, distance, least, most, held };
}

/** Makes room beside the selection without a pointer. The board shows it before anything changes. */
export function useRoom({ desk, gesture }: RoomSurroundings): RoomChoice {
  const chosen = shallowRef<ChosenRoom | null>(null);
  let session: RoomSession | null = null;

  function open(axis: RoomAxis): void {
    const engine = desk()?.engine;
    session = engine?.makeRoom(axis) ?? null;
    if (session === null)
      engine?.afterLoading(() => {
        open(axis);
      });
    else chosen.value = shownAt(session, axis, usualDistance);
  }

  function widen(wanted: number): void {
    if (session === null || chosen.value === null) return;
    chosen.value = shownAt(session, chosen.value.axis, wanted);
  }

  function close(): RoomSession | null {
    const former = session;
    session = null;
    chosen.value = null;
    return former;
  }

  function end(act: 'finish' | 'cancel'): void {
    const former = close();
    if (former === null) return;
    former[act]();
    desk()?.engine.focus();
  }

  // Another gesture on the canvas has ended it.
  watch(gesture, (now, before) => {
    if (before === 'room' && now !== 'room') close();
  });

  return {
    chosen,
    start: () => {
      open('x');
    },
    turn: (axis) => {
      if (chosen.value !== null) open(axis);
    },
    widen,
    confirm: () => {
      end('finish');
    },
    cancel: () => {
      end('cancel');
    },
  };
}
