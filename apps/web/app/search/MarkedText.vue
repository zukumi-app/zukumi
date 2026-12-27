<script setup lang="ts">
import { highlight } from './highlight';

const { value, search } = defineProps<{ value: string; search: string }>();
const parts = computed(() => highlight(value, search));
</script>

<template>
  <span>
    <template v-for="(part, index) in parts" :key="index">
      <mark v-if="part.isMatch" class="rounded-note bg-active text-on-active">{{ part.text }}</mark>
      <template v-else>{{ part.text }}</template>
    </template>
  </span>
</template>
