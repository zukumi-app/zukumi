<script setup lang="ts">
/** Shows that every click adds an object to the selection or takes it out, and ends that. */
const emit = defineEmits<{ done: [] }>();
const text = useText();
</script>

<template>
  <div class="floating pointer-events-auto flex min-h-11 items-center gap-3 py-1 ps-4 pe-1.5">
    <p role="status" class="text-small">{{ text('selection.severalHint') }}</p>
    <UButton
      class="shrink-0 pointer-coarse:min-h-11"
      :label="text('selection.severalDone')"
      @click="emit('done')"
    />
  </div>
</template>
