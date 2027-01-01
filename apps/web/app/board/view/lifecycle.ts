import { dismissNotices } from '~/notice/notices';
import { keepPageSize } from '../page-size';
import type { BoardCore } from './core';

/** Begins and ends together with the page. */
export function useBoardLifecycle(core: BoardCore): void {
  const { emit } = core;
  let leavePageSize: (() => void) | null = null;
  onMounted(() => {
    if (core.elements.host.value === null) return;
    leavePageSize = keepPageSize(core.elements.host.value);
    core.start.start(core.elements.host.value).catch((error: unknown) => {
      emit('failed', error);
    });
    globalThis.addEventListener('keydown', core.keyPresses.onNextKey, { capture: true });
    globalThis.addEventListener('keydown', core.keyPresses.onKeydown);
    globalThis.addEventListener('keyup', core.presses.onKeyup);
    globalThis.addEventListener('blur', core.presses.onBlur);
    // The canvas or a menu can keep the event to itself on its way back.
    globalThis.addEventListener('pointerdown', core.presses.onPointerdown, { capture: true });
    globalThis.addEventListener('focusin', core.presses.onFocusin);
    globalThis.addEventListener('online', core.connection.reconnect);
    document.addEventListener('visibilitychange', core.connection.onVisibilityChange);
  });
  onBeforeUnmount(() => {
    leavePageSize?.();
    globalThis.removeEventListener('keydown', core.keyPresses.onNextKey, { capture: true });
    globalThis.removeEventListener('keydown', core.keyPresses.onKeydown);
    globalThis.removeEventListener('keyup', core.presses.onKeyup);
    globalThis.removeEventListener('blur', core.presses.onBlur);
    globalThis.removeEventListener('pointerdown', core.presses.onPointerdown, { capture: true });
    globalThis.removeEventListener('focusin', core.presses.onFocusin);
    globalThis.removeEventListener('online', core.connection.reconnect);
    document.removeEventListener('visibilitychange', core.connection.onVisibilityChange);
    core.confirming.bundle.stop();
    dismissNotices();
    core.writing.writing.close();
    core.contents.pictures.close();
    core.desk?.close();
  });
}
