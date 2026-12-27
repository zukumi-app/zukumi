<script setup lang="ts">
import { offeredSortKeys, type DocumentView, type Operation, type SortFacts } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { shuffled } from '~/notes/shuffled';
import BarPopover from '~/selection/BarPopover.vue';
import { sortedStack } from './sorted-stack';
import { stackedNotes } from './stacked-notes';
import { fanOut, inOrder, leafThrough, type Stack } from './stack-operations';

/** Leafs through a stack of notes, spreads it, and brings it into another order. */
const { stack, view, side, facts } = defineProps<{
  stack: Stack;
  view: DocumentView;
  side: 'top' | 'bottom';
  /** What the notes can be sorted by. */
  facts: Pick<SortFacts, 'votes' | 'authorDisplay'>;
}>();
const emit = defineEmits<{ change: [operations: Operation[]]; layOut: [] }>();
const text = useText();

const notes = computed(() => stackedNotes(stack.id, view));
const canOrder = computed(() => notes.value.length > 1);
/** Words need a list of their own, which only the panel for sorting loads. */
const sortKeys = computed(() => offeredSortKeys(facts).filter((key) => key !== 'keyword'));

function shuffle(): void {
  emit('change', inOrder(shuffled(notes.value.map(({ id }) => id))));
}
</script>

<template>
  <BarButton
    :label="text('stack.previous')"
    :disabled="!canOrder"
    @click="emit('change', leafThrough(stack.id, -1, view))"
  >
    <AppIcon name="arrow" class="rotate-180" />
  </BarButton>
  <BarButton
    :label="text('stack.next')"
    :disabled="!canOrder"
    @click="emit('change', leafThrough(stack.id, 1, view))"
  >
    <AppIcon name="arrow" />
  </BarButton>
  <BarButton
    :label="text('stack.fan')"
    :pressed="stack.props.fan === 'open'"
    @click="emit('change', [fanOut(stack)])"
  >
    <AppIcon name="columns" />
  </BarButton>
  <BarPopover :side="side" :label="text('stack.order')">
    <template #button><AppIcon name="rows" /></template>
    <template #default="{ close }">
      <div class="flex flex-col items-stretch gap-1">
        <UButton
          color="neutral"
          variant="ghost"
          :label="text('stack.shuffle')"
          :disabled="!canOrder"
          @click="shuffle"
        />
        <UButton
          v-for="key in sortKeys"
          :key="key"
          color="neutral"
          variant="ghost"
          :label="text(`stack.sort.${key}`)"
          :disabled="!canOrder"
          @click="(emit('change', sortedStack(notes, key, facts)), close())"
        />
      </div>
    </template>
  </BarPopover>
  <BarButton :label="text('stack.layOut')" @click="emit('layOut')">
    <AppIcon name="grid" />
  </BarButton>
</template>
