import type { Rect } from '@zukumi/model';
import { onMounted, shallowRef, watch, type Ref, type ShallowRef } from 'vue';

/** The part of an element that is needed to know what it covers. */
interface Measured {
  readonly dataset: Readonly<Partial<Record<string, string>>>;
  getBoundingClientRect: () => Rect;
}

/** Areas of the canvas that floating bars cover, and the size of the canvas itself. */
export function useObstacles(
  canvas: Readonly<Ref<Measured | null>>,
  bars: Readonly<Ref<Measured | null>>[],
): {
  rects: Readonly<ShallowRef<readonly Rect[]>>;
  /** With its place in the window. Without a width as long as the canvas has never been on the page. */
  size: Readonly<ShallowRef<Rect>>;
  /** For bars that have moved without changing their size. */
  measure: () => void;
} {
  const rects = shallowRef<readonly Rect[]>([]);
  const size = shallowRef<Rect>({ x: 0, y: 0, width: 0, height: 0 });

  function measureCanvas(): Rect | null {
    const frame = canvas.value?.getBoundingClientRect() ?? null;
    // Off the page there is nothing to measure, and what is known stays.
    if (frame !== null && frame.width > 0) {
      size.value = { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
    }
    return frame;
  }

  function measure(): void {
    const frame = measureCanvas();
    if (frame === null) return;
    rects.value = bars.flatMap((bar) => {
      const box = bar.value?.getBoundingClientRect();
      // A bar that is away for the moment covers nothing.
      if (box === undefined || box.width === 0 || bar.value?.dataset['away'] !== undefined)
        return [];
      return [{ x: box.x - frame.x, y: box.y - frame.y, width: box.width, height: box.height }];
    });
  }

  // The observer tells the size a little later, and the bars wait for it.
  onMounted(measureCanvas);
  const observer = new ResizeObserver(measure);
  watch(
    [canvas, ...bars],
    (elements, _before, onCleanup) => {
      for (const element of elements) {
        if (element instanceof Element) observer.observe(element);
      }
      onCleanup(() => {
        observer.disconnect();
      });
    },
    { immediate: true, flush: 'post' },
  );
  return { rects, size, measure };
}
