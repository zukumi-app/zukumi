<script setup lang="ts">
import type { BoardObject } from '@zukumi/model';
import { isOnPaper } from '~/writing/paper';
import type { WordLookChange } from './text-style';
import TextStyleControls from './TextStyleControls.vue';
import { hasOpenColor, hasWords, wholeLookOf } from './whole-style';

/** The look of all words in the selected objects. */
const { objects, side } = defineProps<{
  objects: readonly BoardObject[];
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{ change: [change: WordLookChange] }>();
</script>

<template>
  <TextStyleControls
    v-if="hasWords(objects)"
    :side="side"
    :look="wholeLookOf(objects)"
    :has-color="hasOpenColor(objects)"
    :is-on-paper="objects.every(isOnPaper)"
    @change="emit('change', $event)"
  />
</template>
