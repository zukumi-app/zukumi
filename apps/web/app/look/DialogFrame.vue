<script setup lang="ts">
import AppIcon from './AppIcon.vue';

/** Dialog with a title and a button to close it. */
const {
  title,
  description = undefined,
  isWide = false,
} = defineProps<{ title: string; description?: string; isWide?: boolean }>();
const emit = defineEmits<{ close: [] }>();
defineSlots<{ default(): unknown; description?(): unknown; footer?(): unknown }>();
const text = useText();

// A footer takes no room as long as it only holds the empty place for messages.
const ui = computed(() => ({
  footer: 'has-[>[role=status]:only-child:empty]:p-0',
  ...(isWide && { content: 'max-w-(--sr-component-dialog-wide-width)' }),
}));
</script>

<template>
  <UModal
    :open="true"
    :title="title"
    :description="description"
    :ui="ui"
    @update:open="emit('close')"
  >
    <template v-if="$slots.description" #description><slot name="description" /></template>
    <template #close>
      <!-- Without a tooltip, which would open together with the dialog. -->
      <button
        type="button"
        class="-me-2 ms-auto self-start grid size-9 shrink-0 place-items-center rounded-sm hover:bg-hover pointer-coarse:me-0 pointer-coarse:size-11"
        :aria-label="text('common.close')"
        @click="emit('close')"
      >
        <AppIcon name="close" />
      </button>
    </template>
    <template v-if="$slots.default" #body><slot /></template>
    <template v-if="$slots.footer" #footer><slot name="footer" /></template>
  </UModal>
</template>
