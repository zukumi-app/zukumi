import type { Id, Rect } from '@zukumi/model';
import { useSlideView } from '~/presentation/use-slide-view';
import type { BoardCore } from './core';

export interface BoardSlidePart {
  readonly slideArea: ComputedRef<Rect | null>;
}

/** The slide of a presentation. */
export function useBoardSlide(core: BoardCore): BoardSlidePart {
  const { props, emit } = core;
  let filled: Id | null = null;

  /** Where the slide lies on the board, `null` without one or once it is gone. */
  const slideArea = computed(() => {
    toValue(core.state.revision);
    return props.slide === null ? null : (core.desk?.engine.bounds(props.slide) ?? null);
  });
  useSlideView({
    slide: () => props.slide,
    room: () => {
      toValue(core.elements.obstacles);
      // The toolbar comes and goes with the tools, and the slide shall not move for that.
      return [
        core.elements.strip.value?.offsetHeight,
        core.elements.panel.value?.offsetWidth,
        core.elements.panel.value?.offsetHeight,
      ];
    },
    size: () =>
      `${String(core.elements.canvasSize.value.width)} ${String(core.elements.canvasSize.value.height)}`,
    current: () => core.desk?.engine.camera.view ?? null,
    view: computed(() => core.state.engineState.value?.goal ?? null),
    isThere: () => slideArea.value !== null,
    isWriting: () => core.writing.writing.object.value !== null,
    isBusy: core.acting.isBusy,
    fill: (id) => {
      const camera = core.desk?.engine.camera;
      const fill = (): void => camera?.fill(id);
      // The same slide only gets another size.
      if (id === filled) camera?.atOnce(fill);
      else fill();
      filled = id;
      return camera?.view ?? null;
    },
    strayed: () => {
      emit('strayed');
    },
    afterLayout: (run) => {
      requestAnimationFrame(run);
    },
  });

  watch(
    () => props.slide,
    (shown) => {
      if (shown === null) filled = null;
      core.desk?.engine.update({ slide: shown });
    },
  );

  return { slideArea };
}
