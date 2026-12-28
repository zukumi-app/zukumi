<script setup lang="ts">
import type { BoardFilter } from '@zukumi/model/service';
import { boardOrders, type BoardChoice, type BoardLayout } from './choice';

/** Which boards of a long list are shown, in which order and how. */
const { choice, filters, layout } = defineProps<{
  choice: BoardChoice;
  filters: readonly BoardFilter[];
  layout: BoardLayout;
}>();
const emit = defineEmits<{
  choose: [change: Partial<BoardChoice>];
  layout: [layout: BoardLayout];
}>();
const text = useText();

const layouts = ['list', 'tiles'] as const;
const filterItems = computed(() =>
  filters.map((value) => ({ value, label: text(`overview.showing.${value}`) })),
);
const orderItems = computed(() =>
  boardOrders.map((value) => ({ value, label: text(`overview.sorting.${value}`) })),
);
</script>

<template>
  <div class="flex flex-wrap items-end gap-x-4 gap-y-3">
    <UFormField :label="text('overview.show')">
      <USelect
        :model-value="choice.show"
        :items="filterItems"
        class="w-40"
        @update:model-value="emit('choose', { show: $event })"
      />
    </UFormField>
    <UFormField :label="text('overview.sort')">
      <USelect
        :model-value="choice.sort"
        :items="orderItems"
        class="w-40"
        @update:model-value="emit('choose', { sort: $event })"
      />
    </UFormField>
    <div role="group" :aria-label="text('overview.layout')" class="flex gap-1">
      <UButton
        v-for="name in layouts"
        :key="name"
        color="neutral"
        variant="ghost"
        class="aria-pressed:bg-active aria-pressed:text-on-active"
        :label="text(`overview.layouts.${name}`)"
        :aria-pressed="name === layout"
        @click="emit('layout', name)"
      />
    </div>
  </div>
</template>
