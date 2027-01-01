<script setup lang="ts">
import { SlidePress } from './swipe';

/** Lies over the slide on the full screen, so that a touch turns the page and moves nothing. */
const emit = defineEmits<{ turn: [step: 1 | -1] }>();
const press = new SlidePress();

function release(event: PointerEvent): void {
  const step = press.end(event);
  if (step !== null) emit('turn', step);
}
</script>

<template>
  <div
    class="absolute inset-0 touch-none select-none"
    @pointerdown="press.begin($event)"
    @pointerup="release"
    @pointercancel="press.cancel()"
  />
</template>
