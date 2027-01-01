import type { Id, Rect } from '@zukumi/model';
import { useShownSlide } from '~/presentation/use-shown-slide';
import { useSlideView } from '~/presentation/use-slide-view';
import type { BoardCore } from './core';

export interface BoardSlidePart {
  readonly shownSlide: Readonly<Ref<Id | null>>;
  readonly slideArea: ComputedRef<Rect | null>;
}

/** The slide of a presentation. */
export function useBoardSlide(core: BoardCore): BoardSlidePart {
  const { props, emit } = core;
  let filled: Id | null = null;
  const shownSlide = useShownSlide(() => props.slide, core.acting.isBusy);

  /** Where the slide lies on the board, `null` without one or once it is gone. */
  const slideArea = computed(() => {
    toValue(core.state.revision);
    const slide = shownSlide.value;
    return slide === null ? null : (core.desk?.engine.bounds(slide) ?? null);
  });
  useSlideView({
    slide: () => shownSlide.value,
    room: () => roomTakenBy(core),
    size: () =>
      `${String(core.elements.canvasSize.value.width)} ${String(core.elements.canvasSize.value.height)}`,
    current: () => core.desk?.engine.camera.view ?? null,
    view: computed(() => core.state.engineState.value?.goal ?? null),
    area: () => slideArea.value,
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

  watch(shownSlide, (shown) => {
    if (shown === null) filled = null;
    core.desk?.engine.update({ slide: shown });
  });

  return { slideArea, shownSlide };
}

/** The toolbar comes and goes with the tools, and the slide shall not move for that. */
function roomTakenBy({ elements }: BoardCore): (number | undefined)[] {
  toValue(elements.obstacles);
  return [
    elements.strip.value?.offsetHeight,
    elements.panel.value?.offsetWidth,
    elements.panel.value?.offsetHeight,
  ];
}
