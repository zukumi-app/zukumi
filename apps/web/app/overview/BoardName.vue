<script setup lang="ts">
import type { BoardSummary } from '@zukumi/model/service';

/** Opens the board, or picks it. Whatever contains it reacts as a whole. */
withDefaults(
  defineProps<{
    board: BoardSummary;
    /** Missing as long as nobody picks boards. */
    isPicked?: boolean | undefined;
  }>(),
  { isPicked: undefined },
);
const emit = defineEmits<{ pick: [board: BoardSummary] }>();

// Controls are large, and most people never pick boards.
const BoardPick = defineAsyncComponent(() => import('./BoardPick.vue'));
</script>

<template>
  <BoardPick
    v-if="isPicked !== undefined"
    :board="board"
    :is-picked="isPicked"
    @pick="emit('pick', $event)"
  />
  <RouterLink v-else :to="`/boards/${board.id}`" class="link break-words">
    <bdi>{{ board.name }}</bdi>
  </RouterLink>
</template>

<style scoped>
.link::after {
  position: absolute;
  content: '';
  inset: 0;
}

.link:focus-visible {
  outline: none;
}

.link:focus-visible::after {
  border-radius: var(--zk-rounded-frame);
  outline: 2px solid var(--zk-color-focus);
  outline-offset: var(--name-ring, 6px);
}
</style>
