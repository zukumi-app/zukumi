import type { Id, Rect } from '@zukumi/model';
import type { BoardView } from '@zukumi/model/service';
import { computed, watch, type Ref } from 'vue';

export interface SlideViewPorts {
  slide: () => Id | null;
  /** Changes with everything that decides how much room a slide has. */
  room: () => unknown;
  /** Of the canvas. Another size moves the board by itself. */
  size: () => string;
  /** `null` until there is a first picture. */
  readonly view: Readonly<Ref<BoardView | null>>;
  /** The same without waiting for the next picture. */
  current: () => BoardView | null;
  /** Where the frame lies on the board, `null` while it is not there. */
  area: (slide: Id) => Rect | null;
  isWriting: () => boolean;
  /** Whether the person is writing or dragging. */
  isBusy: () => boolean;
  /** Shows the slide and answers with the new view. */
  fill: (slide: Id) => BoardView | null;
  strayed: () => void;
  /** Runs something once the canvas knows its new size. */
  afterLayout: (run: () => void) => void;
}

/** Keeps the slide in view, and notices when the person looks somewhere else. */
export function useSlideView(ports: SlideViewPorts): void {
  let filled: string | null = null;
  let shown: BoardView | null = null;
  let size = '';
  let isWaiting = false;
  const wanted = computed(() => {
    const slide = ports.slide();
    if (slide === null || ports.view.value === null) return null;
    const area = ports.area(slide);
    if (area === null) return null;
    return { slide, key: JSON.stringify([slide, area, ports.size(), ports.room()]) };
  });

  function fill(): void {
    isWaiting = false;
    if (wanted.value === null || wanted.value.key === filled || ports.isBusy()) return;
    const view = ports.current();
    const isMoved = shown !== null && view !== null && !isSame(view, shown);
    if (isMoved && filled !== null && ports.size() === size) {
      shown = null;
      ports.strayed();
      // Whoever presents stays with the slides, and sees the whole one again.
      isWaiting = true;
      ports.afterLayout(fill);
      return;
    }
    filled = wanted.value.key;
    size = ports.size();
    shown = ports.fill(wanted.value.slide);
  }

  watch(
    [wanted, () => ports.isBusy()],
    () => {
      if (wanted.value === null) {
        filled = null;
        shown = null;
      } else if (!isWaiting) {
        isWaiting = true;
        ports.afterLayout(fill);
      }
    },
    { flush: 'post', immediate: true },
  );

  watch(ports.view, (view) => {
    if (shown === null || view === null || isSame(view, shown)) return;
    // The keyboard of a phone moves the board, too. The slide comes back after writing.
    if (ports.isWriting()) filled = null;
    // Another size moves the board as well, before the slide is fitted again.
    else if (ports.size() === size) ports.strayed();
  });
}

function isSame(one: BoardView, other: BoardView): boolean {
  return (
    one.zoom === other.zoom && one.center.x === other.center.x && one.center.y === other.center.y
  );
}
