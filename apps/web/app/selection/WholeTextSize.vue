<script setup lang="ts">
import type { BoardObject } from '@zukumi/model';
import TextSizeChoice from './TextSizeChoice.vue';
import { hasWholeSize, mostSizeFor, usualSizeOf, wholeSizeOf, type ShownSize } from './whole-size';

/** The size of all words at once, for objects that choose it themselves otherwise. */
const { objects, side, shownSize } = defineProps<{
  objects: readonly BoardObject[];
  /** What a note has room for can be less than somebody has chosen. */
  shownSize: ShownSize;
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{
  choose: [fontSize: number | null];
  /** Several sizes, each of which goes to its next one. */
  step: [by: 1 | -1];
}>();
</script>

<template>
  <TextSizeChoice
    v-if="hasWholeSize(objects)"
    :side="side"
    :chosen="wholeSizeOf(objects, shownSize)"
    :real="usualSizeOf(objects, shownSize)"
    :most="mostSizeFor(objects)"
    :usual="null"
    :largest="72"
    @choose="emit('choose', $event)"
    @follow="emit('choose', null)"
    @step="emit('step', $event)"
  />
</template>
