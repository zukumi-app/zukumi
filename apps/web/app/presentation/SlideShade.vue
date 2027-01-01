<script setup lang="ts">
import type { Rect } from '@zukumi/model';
import type { BoardView } from '@zukumi/model/service';
import { rectOnCanvas, type CanvasSize } from '~/rounds/visible-rect';

/** Covers everything around the slide, also for the pointer, and everything once the slide is gone. */
const { rect, view, canvas } = defineProps<{
  rect: Rect | null;
  view: BoardView;
  canvas: CanvasSize;
}>();

const hole = computed(() => {
  if (rect === null) return 'none';
  const { x, y, width, height } = rectOnCanvas(rect, view, canvas);
  const inPixels = (edge: number): string => `${String(edge)}px`;
  const [left, right] = [inPixels(x), inPixels(x + width)];
  const [top, bottom] = [inPixels(y), inPixels(y + height)];
  const inner = [`${left} ${top}`, `${left} ${bottom}`, `${right} ${bottom}`, `${right} ${top}`];
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${inner.join(', ')}, ${left} ${top})`;
});
</script>

<template>
  <!-- Safari overlooks the hole when it decides who gets the wheel. Without a listener here, the canvas in
    the hole would never hear of it. -->
  <div
    class="absolute inset-0 bg-canvas"
    :style="{ clipPath: hole }"
    aria-hidden="true"
    @wheel.prevent
  />
</template>
