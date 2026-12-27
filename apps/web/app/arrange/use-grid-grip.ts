import type { EngineState, GridSession } from '@zukumi/engine';
import { onScopeDispose, shallowRef, watch, type ShallowRef } from 'vue';
import type { Desk } from '../board/desk';

export interface GridGripSurroundings {
  desk(): Desk | null;
  gesture(): EngineState['gesture'];
}

/** Puts the selection into a grid with the handle beside it. The objects follow at once. */
export function useGridGrip({ desk, gesture }: GridGripSurroundings): {
  /** Null while nobody is choosing. */
  columns: Readonly<ShallowRef<number | null>>;
  /** The chosen grid, or the one that is most like the present shape. */
  arrange: () => void;
  step: (by: 1 | -1) => void;
  /** Follows the pointer until it lets go. */
  drag: (event: PointerEvent) => void;
  cancel: () => void;
} {
  const columns = shallowRef<number | null>(null);
  let session: GridSession | null = null;
  let stopFollowing: (() => void) | null = null;

  function change(act: (open: GridSession) => void): void {
    session ??= desk()?.engine.formGrid() ?? null;
    if (session === null) return;
    act(session);
    columns.value = session.columns;
  }

  function forget(): void {
    stopFollowing?.();
    session = null;
    columns.value = null;
  }

  function cancel(): void {
    const open = session;
    forget();
    open?.cancel();
  }

  function finish(): void {
    const open = session;
    forget();
    if (open === null) return;
    open.finish();
    desk()?.engine.focus();
  }

  function drag({ clientX: start }: PointerEvent): void {
    function follow({ clientX, buttons }: PointerEvent): void {
      // Let go where the page did not hear of it, for example outside the window.
      if (buttons === 0) {
        finish();
        return;
      }
      change((open) => {
        open.widen(clientX - start);
      });
    }
    function giveUp(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      cancel();
      desk()?.engine.focus();
    }
    stopFollowing = () => {
      stopFollowing = null;
      globalThis.removeEventListener('pointermove', follow);
      globalThis.removeEventListener('pointerup', finish);
      globalThis.removeEventListener('pointercancel', cancel);
      globalThis.removeEventListener('keydown', giveUp, { capture: true });
    };
    globalThis.addEventListener('pointermove', follow);
    globalThis.addEventListener('pointerup', finish);
    globalThis.addEventListener('pointercancel', cancel);
    globalThis.addEventListener('keydown', giveUp, { capture: true });
    change((open) => {
      open.widen(0);
    });
  }

  // Another gesture on the canvas, or somebody else, has ended it.
  watch(gesture, (now, before) => {
    if (before === 'grid' && now !== 'grid') forget();
  });
  onScopeDispose(forget);

  return {
    columns,
    arrange: () => {
      change(() => undefined);
      finish();
    },
    step: (by) => {
      change((open) => {
        open.step(by);
      });
    },
    drag,
    cancel,
  };
}
