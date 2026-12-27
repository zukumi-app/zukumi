<script setup lang="ts">
import type { Point } from '@zukumi/model';
import { nextChoices, type NextChoice } from './next-object';

/** Offers what may lie at the open end of a connector. Closing it leaves the end open. */
const { at } = defineProps<{ at: Point }>();
const emit = defineEmits<{ choose: [choice: NextChoice]; close: [] }>();
const text = useText();

const items = computed(() =>
  nextChoices.map((choice) => ({
    label: text(`connector.next.${choice}`),
    onSelect: () => {
      emit('choose', choice);
    },
  })),
);
</script>

<template>
  <UDropdownMenu
    :open="true"
    :items="items"
    :content="{ align: 'start', side: 'bottom', sideOffset: 8 }"
    @update:open="emit('close')"
  >
    <span
      class="absolute size-px"
      :style="{ left: `${at.x}px`, top: `${at.y}px` }"
      aria-hidden="true"
    />
  </UDropdownMenu>
</template>
