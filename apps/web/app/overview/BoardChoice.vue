<script setup lang="ts">
import { boardFilters, boardOrders, type BoardChoice } from './choice';

/** Which boards of a long list are shown and in which order. */
const { choice } = defineProps<{ choice: BoardChoice }>();
const emit = defineEmits<{ choose: [change: Partial<BoardChoice>] }>();
const text = useText();

const filterItems = computed(() =>
  boardFilters.map((value) => ({ value, label: text(`overview.showing.${value}`) })),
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
  </div>
</template>
