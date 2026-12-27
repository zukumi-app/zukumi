import type { EngineState } from '@zukumi/engine';
import type { Rect } from '@zukumi/model';
import { onBeforeUnmount, readonly, shallowRef, watch, type Ref } from 'vue';

/** What notices have to leave free on a board. */
export interface NoticeRoom {
  /** The canvas within the window. Everything else is measured from its corner. */
  readonly canvas: Rect;
  readonly bars: readonly Rect[];
  readonly selection: readonly Rect[];
}

const room = shallowRef<NoticeRoom | null>(null);

/** `null` on pages without a board. */
export const noticeRoom = readonly(room);

export function useNoticeRoom({
  canvas,
  bars,
  engineState,
  selectionBar,
  isWriting,
}: {
  canvas: Readonly<Ref<Rect>>;
  bars: Readonly<Ref<readonly Rect[]>>;
  engineState: Readonly<Ref<EngineState | null>>;
  selectionBar: () => Rect | null;
  isWriting: () => boolean;
}): void {
  const isTouch = matchMedia('(pointer: coarse)');

  watch(
    () => ({
      canvas: canvas.value,
      bars: bars.value,
      bounds: engineState.value?.selectionBounds ?? null,
      bar: selectionBar(),
      hasKeyboard: isWriting() && isTouch.matches,
    }),
    ({ canvas: frame, bars: usual, bounds, bar, hasKeyboard }) => {
      // Notices keep still while something is being dragged.
      if (engineState.value !== null && engineState.value.gesture !== 'none') return;
      const keyboard = { x: 0, y: frame.height / 2, width: frame.width, height: frame.height / 2 };
      room.value = {
        canvas: frame,
        // On a touch screen the keyboard and the bar for writing take the lower half.
        bars: hasKeyboard ? [...usual, keyboard] : usual,
        selection: [bounds, bar].filter((area) => area !== null),
      };
    },
    { immediate: true },
  );
  onBeforeUnmount(() => {
    room.value = null;
  });
}
