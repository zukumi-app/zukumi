<script setup lang="ts">
import type { PersonRef } from '@zukumi/model/service';
import PersonFigure from './PersonFigure.vue';

/** A person in a list: figure, whole name, and how much they take care of already. */
const { person, name, count } = defineProps<{
  person: PersonRef;
  name: string;
  /** Zero is not worth saying. */
  count: number;
}>();
defineSlots<{
  /** In place of the plain figure. */
  default?: () => unknown;
}>();
const text = useText();
</script>

<template>
  <slot
    ><PersonFigure :id="person.id" :color="person.color" :picture="person.picture" class="h-7"
  /></slot>
  <span class="min-w-0 flex-1 break-words"
    ><bdi>{{ name }}</bdi></span
  >
  <span v-if="count > 0" class="shrink-0 text-small text-ink-soft tabular-nums">
    {{ text('assign.count', { count }) }}
  </span>
</template>
