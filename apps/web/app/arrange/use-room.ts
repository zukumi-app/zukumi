import type { EngineState, RoomSession } from '@zukumi/engine';
import { shallowRef, watch, type ShallowRef } from 'vue';
import type { Desk } from '../board/desk';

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
  desk(): Desk | null;
  gesture(): EngineState['gesture'];
}

/** Enough for another note beside the present ones. */
const usualDistance = 240;

/** Makes room beside the selection without a pointer. The board shows it before anything changes. */
export function useRoom({ desk, gesture }: RoomSurroundings): {
  /** Null while no room is being made this way. */
  chosen: Readonly<ShallowRef<ChosenRoom | null>>;
  start: () => void;
  turn: (axis: RoomAxis) => void;
  widen: (distance: number) => void;
  confirm: () => void;
  cancel: () => void;
} {
  const chosen = shallowRef<ChosenRoom | null>(null);
  let session: RoomSession | null = null;

  function open(axis: RoomAxis, distance: number): void {
    const engine = desk()?.engine;
    if (engine === undefined) return;
    session = engine.makeRoom(axis);
    const { least, most, held } = session;
    chosen.value = { axis, distance, least, most, held };
    widen(distance);
  }

  function widen(wanted: number): void {
    if (session === null || chosen.value === null) return;
    const { least, most } = chosen.value;
    const distance = Math.min(most, Math.max(least, wanted));
    session.widen(distance);
    chosen.value = { ...chosen.value, distance };
  }

  function end(act: (open: RoomSession) => void): void {
    if (session === null) return;
    const open = session;
    session = null;
    chosen.value = null;
    act(open);
    desk()?.engine.focus();
  }

  // Another gesture on the canvas has ended it.
  watch(gesture, (now, before) => {
    if (before !== 'room' || now === 'room') return;
    session = null;
    chosen.value = null;
  });

  return {
    chosen,
    start: () => {
      open('x', usualDistance);
    },
    turn: (axis) => {
      if (chosen.value !== null) open(axis, usualDistance);
    },
    widen,
    confirm: () => {
      end((open) => {
        open.finish();
      });
    },
    cancel: () => {
      end((open) => {
        open.cancel();
      });
    },
  };
}
