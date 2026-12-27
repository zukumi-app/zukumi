<script setup lang="ts">
import type { Point } from '@zukumi/model';
import { swipeOf } from './swipe';

/** Lies over the slide on the full screen, so that a touch turns the page and moves nothing. */
const emit = defineEmits<{ turn: [step: 1 | -1] }>();
let start: Point | null = null;

function press({ isPrimary, clientX, clientY }: PointerEvent): void {
  start = isPrimary ? { x: clientX, y: clientY } : null;
}

function release({ clientX, clientY }: PointerEvent): void {
  if (start === null) return;
  const step = swipeOf(start, { x: clientX, y: clientY });
  start = null;
  if (step !== null) emit('turn', step);
}
</script>

<template>
  <div
    class="absolute inset-0 touch-none select-none"
    @pointerdown="press"
    @pointerup="release"
    @pointercancel="start = null"
  />
</template>
