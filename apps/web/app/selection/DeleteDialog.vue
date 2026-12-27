<script setup lang="ts">
import DialogFrame from '~/look/DialogFrame.vue';

/** Names the number of notes of others first. Deleting many of them by mistake would hit them all. */
const { count } = defineProps<{ count: number }>();
const emit = defineEmits<{ confirm: []; close: [] }>();
const text = useText();

/** The harmless answer comes first, so that Enter alone deletes nothing. */
const vFocus = {
  mounted: (button: HTMLElement) => {
    button.focus();
  },
};
</script>

<template>
  <DialogFrame
    :title="text('deleting.title', { count })"
    :description="text('deleting.hint')"
    @close="emit('close')"
  >
    <div class="flex flex-wrap gap-2">
      <UButton
        v-focus
        color="neutral"
        variant="outline"
        :label="text('common.cancel')"
        @click="emit('close')"
      />
      <UButton :label="text('deleting.confirm', { count })" @click="emit('confirm')" />
    </div>
  </DialogFrame>
</template>
