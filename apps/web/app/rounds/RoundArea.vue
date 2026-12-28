<script setup lang="ts">
import type { Rect } from '@zukumi/model';
import type { BoardView } from '@zukumi/model/service';
import { rectOnCanvas, type CanvasSize } from './visible-rect';

/** Marks the part of the board in which everybody writes hidden notes. */
const { rect, view, canvas } = defineProps<{ rect: Rect; view: BoardView; canvas: CanvasSize }>();

const place = computed(() => {
  const { x, y, width, height } = rectOnCanvas(rect, view, canvas);
  return {
    transform: `translate(${String(x)}px, ${String(y)}px)`,
    width: `${String(width)}px`,
    height: `${String(height)}px`,
  };
});
</script>

<template>
  <div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
    <div class="area absolute top-0 left-0 rounded-frame" :style="place" />
  </div>
</template>

<style scoped>
.area {
  border: 2px dashed var(--zk-color-ink-soft);
}
</style>
