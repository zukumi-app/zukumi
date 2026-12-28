<script setup lang="ts">
import type { BoardSummary } from '@zukumi/model/service';

/** Picks a board. Whatever contains it reacts as a whole. */
const { board } = defineProps<{ board: BoardSummary; isPicked: boolean }>();
const emit = defineEmits<{ pick: [board: BoardSummary] }>();
const name = computed(() => board.name);
</script>

<template>
  <UCheckbox
    :model-value="isPicked"
    :label="name"
    :ui="{
      root: 'items-center',
      base: 'relative z-1',
      label: 'text-label break-words after:absolute after:inset-0',
    }"
    @update:model-value="emit('pick', board)"
  />
</template>
