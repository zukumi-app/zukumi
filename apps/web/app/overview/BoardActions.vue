<script setup lang="ts">
import type { BoardSummary } from '@zukumi/model/service';
import AppIcon from '~/look/AppIcon.vue';
import { mayCopy } from './may-copy';
import { mayRename } from './may-rename';

/** What can be done with a board without opening it. */
const { board } = defineProps<{ board: BoardSummary }>();
const emit = defineEmits<{
  share: [board: BoardSummary];
  favorite: [board: BoardSummary];
  menu: [board: BoardSummary, at: HTMLElement];
}>();
const text = useText();

function openMenu({ currentTarget }: MouseEvent): void {
  if (currentTarget instanceof HTMLElement) emit('menu', board, currentTarget);
}
</script>

<template>
  <div class="relative z-1 flex shrink-0">
    <button
      v-if="!board.isVisit"
      type="button"
      class="action favorite"
      :aria-label="text('overview.addFavorite', { board: board.name })"
      :aria-pressed="board.isFavorite"
      @click="emit('favorite', board)"
    >
      <AppIcon name="star" />
    </button>
    <button
      v-if="board.right === 'full'"
      type="button"
      class="action"
      :aria-label="text('overview.shareBoard', { board: board.name })"
      @click="emit('share', board)"
    >
      <AppIcon name="share" />
    </button>
    <button
      v-if="mayRename(board) || mayCopy(board) || board.right === 'full'"
      type="button"
      class="action"
      :aria-label="text('overview.more_actions', { board: board.name })"
      aria-haspopup="menu"
      @click="openMenu"
    >
      <AppIcon name="more" />
    </button>
  </div>
</template>

<style scoped>
.action {
  display: grid;
  block-size: 36px;
  border-radius: var(--zk-rounded-sm);
  inline-size: 36px;
  place-items: center;
}

.action:hover {
  background: var(--zk-color-hover);
}

.favorite[aria-pressed='true'] :deep(path) {
  fill: currentColor;
}

@media (pointer: coarse) {
  .action {
    block-size: 44px;
    inline-size: 44px;
  }
}
</style>
