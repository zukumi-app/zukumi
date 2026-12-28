<script setup lang="ts">
import ActionTile from '~/workshop/ActionTile.vue';
import type { Presentation } from './use-presentation';

/** Part of the workshop menu. Whoever may control can take over from somebody else, but not in passing. */
const { presentation, hasSlides } = defineProps<{
  presentation: Presentation;
  hasSlides: boolean;
}>();
const emit = defineEmits<{ close: [] }>();
const text = useText();
const { presenter, isPresenting } = presentation;

/** Somebody wanted to present a board without slides. */
const isHintShown = shallowRef(false);

const label = computed(() => {
  if (isPresenting.value) return text('presentation.end');
  return text(presenter.value === null ? 'presentation.start' : 'presentation.takeOver');
});

function run(): void {
  if (!hasSlides && presenter.value === null) {
    isHintShown.value = true;
    return;
  }
  // The menu gives the focus back first, so that the bar can take it.
  emit('close');
  void (isPresenting.value ? presentation.end() : presentation.start());
}
</script>

<template>
  <ActionTile icon="present" :label="label" @click="run" />
  <p role="status" class="col-span-2 text-small empty:sr-only">
    {{ isHintShown ? text('presentation.noFrames') : '' }}
  </p>
</template>
