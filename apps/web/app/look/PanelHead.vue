<script setup lang="ts">
import AppIcon from './AppIcon.vue';

/** First line of every panel beside or above the board. */
const { title } = defineProps<{ title: string }>();
const emit = defineEmits<{ close: [] }>();
const text = useText();
const heading = useTemplateRef<HTMLElement>('heading');

/** In a low window the panel can stand below what is shown. */
onMounted(() => {
  heading.value?.closest('[data-area="panel"]')?.scrollIntoView({ block: 'nearest' });
});

defineExpose({
  focusTitle: () => {
    heading.value?.focus();
  },
});
</script>

<template>
  <div class="flex shrink-0 items-center gap-2">
    <h2 ref="heading" tabindex="-1" class="min-w-0 flex-1 text-title">{{ title }}</h2>
    <button
      type="button"
      class="-me-1 grid size-9 shrink-0 place-items-center rounded-sm hover:bg-hover pointer-coarse:size-11"
      :aria-label="text('common.close')"
      @click="emit('close')"
    >
      <AppIcon name="close" />
    </button>
  </div>
</template>
