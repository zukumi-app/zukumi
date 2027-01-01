<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import { longestText } from './choice';

/** Finds boards by their names while somebody is typing. */
const { text: current } = defineProps<{ text: string }>();
const emit = defineEmits<{
  search: [text: string];
  /** Somebody has finished and wants to go on with the matches. */
  leave: [text: string];
  /** Somebody types on, or goes elsewhere by themselves. */
  stay: [];
}>();
const text = useText();

/** As with the search, typing has to rest first. */
const restMs = 400;
const entered = shallowRef(current);
let timer: ReturnType<typeof setTimeout> | undefined;

function search(): void {
  clearTimeout(timer);
  const wanted = entered.value.trim();
  if (wanted !== current) emit('search', wanted);
}

function type(): void {
  clearTimeout(timer);
  emit('stay');
  timer = setTimeout(search, restMs);
}

function finish(): void {
  search();
  emit('leave', entered.value.trim());
}

// Somebody has taken the filter back elsewhere on the page.
watch(
  () => current,
  (now) => {
    if (now !== entered.value.trim()) entered.value = now;
  },
);
onBeforeUnmount(() => {
  clearTimeout(timer);
});
</script>

<template>
  <form role="search" class="max-w-[420px]" @submit.prevent="finish" @focusout="emit('stay')">
    <UInput
      v-model="entered"
      type="search"
      autocomplete="off"
      :aria-label="text('overview.search')"
      :placeholder="text('overview.search')"
      :maxlength="longestText"
      class="w-full"
      @update:model-value="type"
    >
      <template #leading><AppIcon name="search" /></template>
    </UInput>
  </form>
</template>
