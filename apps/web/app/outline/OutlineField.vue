<script setup lang="ts">
/**
 * Where the writing field stands. The field itself lives in an element that outlasts this place, so
 * that writing goes on when the entry moves to another section.
 */
const { host } = defineProps<{ host: HTMLElement }>();
const emit = defineEmits<{ leave: [] }>();
const root = useTemplateRef<HTMLElement>('root');

onMounted(() => {
  root.value?.append(host);
});

/** The field of the next cell may take over, and another window may have the focus for a while. */
async function leave(): Promise<void> {
  await nextTick();
  if (document.hasFocus() && !host.contains(document.activeElement)) emit('leave');
}
</script>

<template>
  <div
    ref="root"
    class="field mx-2 my-1 rounded-sm border border-edge bg-ground px-2 py-1.5"
    @focusout="leave"
    @keydown.esc.stop
  />
</template>

<style scoped>
.field:focus-within {
  outline: 2px solid var(--zk-color-focus);
  outline-offset: -1px;
}
</style>
