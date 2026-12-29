<script setup lang="ts">
import type { BoardSummary, PlaceChoice } from '@zukumi/model/service';
import type { RouteLocationRaw } from 'vue-router';
import { dragLeave, dragOver, isTarget, takeDropped } from './dragged-board';

/** The way to one place. A board can be dropped on it if it leads to a team or a project. */
const { place = null } = defineProps<{
  to: RouteLocationRaw;
  isCurrent: boolean;
  place?: PlaceChoice | null;
}>();
const emit = defineEmits<{ drop: [board: BoardSummary, place: PlaceChoice] }>();
defineSlots<{ default: () => unknown }>();

function over(event: DragEvent): void {
  if (place !== null) dragOver(event, place);
}

function drop(event: DragEvent): void {
  if (place === null) return;
  event.preventDefault();
  const board = takeDropped();
  if (board !== null) emit('drop', board, place);
}
</script>

<template>
  <RouterLink
    :to="to"
    class="place"
    :class="{ target: place !== null && isTarget(place) }"
    :aria-current="isCurrent ? 'page' : undefined"
    @dragover="over"
    @dragleave="dragLeave"
    @drop="drop"
  >
    <slot />
  </RouterLink>
</template>

<style scoped>
.place {
  display: flex;
  align-items: center;
  border-radius: var(--zk-rounded-sm);
  gap: var(--zk-spacing-2);
  min-block-size: 40px;
  padding-inline: 12px;
}

.place:hover {
  background: var(--zk-color-hover);
}

.place[aria-current='page'] {
  background: var(--zk-color-active);
  color: var(--zk-color-on-active);
}

.place.target {
  outline: 2px solid var(--zk-color-focus);
}

@media (pointer: coarse) {
  .place {
    min-block-size: 44px;
  }
}
</style>
