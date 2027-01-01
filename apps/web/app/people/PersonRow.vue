<script setup lang="ts">
import type { PersonRef } from '@zukumi/model/service';
import PersonFigure from './PersonFigure.vue';

/** A person in a list: figure, whole name, and how much they take care of already. */
const { person, name, count, isAway } = defineProps<{
  person: PersonRef;
  name: string;
  /** Zero is not worth saying. */
  count: number;
  isAway?: boolean;
}>();
defineSlots<{
  /** In place of the plain figure. */
  default?: () => unknown;
}>();
const text = useText();
</script>

<template>
  <slot
    ><PersonFigure
      :id="person.id"
      :name="person.name"
      :color="person.color"
      :picture="person.picture"
      :is-away="isAway"
      class="h-7"
  /></slot>
  <span class="flex min-w-0 flex-1 flex-col">
    <bdi class="break-words">{{ name }}</bdi>
    <span v-if="count > 0" class="text-small text-ink-soft tabular-nums">
      {{ text('assign.count', { count }) }}
    </span>
  </span>
</template>
