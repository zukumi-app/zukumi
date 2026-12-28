import type { EngineState, GridSession, Engine } from '@zukumi/engine';
import { onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';

export interface GridGripSurroundings {
  desk: () => { readonly engine: Pick<Engine, 'formGrid' | 'focus'> } | null;
  gesture: () => EngineState['gesture'];
}

export interface GridGrip {
  /** Null while nobody is choosing. */
  columns: Readonly<ShallowRef<number | null>>;
  /** The chosen grid, or the one that is most like the present shape. */
  arrange: () => void;
  step: (by: 1 | -1) => void;
  /** Follows the pointer until it lets go. */
  drag: (event: Pick<PointerEvent, 'clientX'>) => void;
  cancel: () => void;
}

/** The grid the engine shows while somebody chooses how many columns it has. */
class GridChoice {
  readonly columns = shallowRef<number | null>(null);
  readonly #desk: GridGripSurroundings['desk'];
  #session: GridSession | null = null;

  constructor(desk: GridGripSurroundings['desk']) {
    this.#desk = desk;
  }

  change(act: (open: GridSession) => void): void {
    this.#session ??= this.#desk()?.engine.formGrid() ?? null;
    if (this.#session === null) return;
    act(this.#session);
    this.columns.value = this.#session.columns;
  }

  /** Forgets the choice and answers what was open. */
  close(): GridSession | null {
    const open = this.#session;
    this.#session = null;
    this.columns.value = null;
    return open;
  }
}

/** Puts the selection into a grid with the handle beside it. The objects follow at once. */
export function useGridGrip({ desk, gesture }: GridGripSurroundings): GridGrip {
  const choice = new GridChoice(desk);
  let stopFollowing = (): void => undefined;

  function close(): GridSession | null {
    stopFollowing();
    return choice.close();
  }

  function cancel(): void {
    close()?.cancel();
  }

  function finish(): void {
    const open = close();
    if (open === null) return;
    open.finish();
    desk()?.engine.focus();
  }

  function giveUp(): void {
    cancel();
    desk()?.engine.focus();
  }

  function drag({ clientX: start }: Pick<PointerEvent, 'clientX'>): void {
    const move = (x: number): void => {
      choice.change((open) => {
        open.widen(x - start);
      });
    };
    stopFollowing = followPointer({ move, finish, cancel, giveUp });
    move(start);
  }

  // Another gesture on the canvas, or somebody else, has ended it.
  watch(gesture, (now, before) => {
    if (before === 'grid' && now !== 'grid') close();
  });
  onScopeDispose(() => {
    close();
  });

  return {
    columns: choice.columns,
    arrange: () => {
      choice.change(() => undefined);
      finish();
    },
    step: (by) => {
      choice.change((open) => {
        open.step(by);
      });
    },
    drag,
    cancel,
  };
}

interface Followed {
  move: (x: number) => void;
  finish: () => void;
  cancel: () => void;
  /** With the keyboard. */
  giveUp: () => void;
}

/** Follows the pointer over the whole window. Answers how to stop that. */
function followPointer({ move, finish, cancel, giveUp }: Followed): () => void {
  const following = new AbortController();
  const { signal } = following;
  const follow = ({ clientX, buttons }: PointerEvent): void => {
    // Let go where the page did not hear of it, for example outside the window.
    if (buttons === 0) finish();
    else move(clientX);
  };
  globalThis.addEventListener('pointermove', follow, { signal });
  globalThis.addEventListener('pointerup', finish, { signal });
  globalThis.addEventListener('pointercancel', cancel, { signal });
  globalThis.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      giveUp();
    },
    { capture: true, signal },
  );
  return () => {
    following.abort();
  };
}
