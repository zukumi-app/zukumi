<script setup lang="ts">
/** Shows that every click on a note gives it to the person in the hand, and ends that. */
const { name } = defineProps<{
  /** Null for the own person. */
  name: string | null;
}>();
const emit = defineEmits<{ done: [] }>();
const text = useText();
</script>

<template>
  <div class="floating pointer-events-auto flex min-h-11 items-center gap-3 py-1 ps-4 pe-1.5">
    <p role="status" class="text-small">
      {{ name === null ? text('assign.holdSelf') : text('assign.hold', { name }) }}
    </p>
    <UButton
      class="shrink-0 pointer-coarse:min-h-11"
      :label="text('selection.severalDone')"
      @click="emit('done')"
    />
  </div>
</template>
