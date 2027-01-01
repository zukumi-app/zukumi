<script setup lang="ts">
import LinkForm from '~/writing/LinkForm.vue';
import type { TextCommand } from '~/writing/text-commands';

/**
 * Where the writing field stands. The field itself lives in an element that outlasts this place, so
 * that writing goes on when the entry moves to another section.
 */
const { host, link } = defineProps<{
  host: HTMLElement;
  /** Where the marked text leads, while the person is asked for it. */
  link: { readonly href: string | null } | null;
}>();
const emit = defineEmits<{ leave: []; run: [command: TextCommand]; back: [] }>();
const root = useTemplateRef<HTMLElement>('root');
const place = useTemplateRef<HTMLElement>('place');
const form = useTemplateRef<{ begin: () => void }>('form');

onMounted(() => {
  place.value?.append(host);
  form.value?.begin();
});
watch(
  () => link,
  () => form.value?.begin(),
  { flush: 'post' },
);

/** The field of the next cell may take over, and another window may have the focus for a while. */
async function leave(): Promise<void> {
  await nextTick();
  if (document.hasFocus() && root.value?.contains(document.activeElement) === false) emit('leave');
}
</script>

<template>
  <div
    ref="root"
    class="field mx-2 my-1 rounded-sm border border-edge bg-ground px-2 py-1.5"
    @focusout="leave"
    @keydown.esc.stop
  >
    <div ref="place" />
    <LinkForm
      v-if="link"
      ref="form"
      class="mt-1.5"
      :link="link.href"
      @run="emit('run', $event)"
      @keydown.esc.prevent="emit('back')"
    />
  </div>
</template>

<style scoped>
.field:focus-within {
  outline: 2px solid var(--zk-color-focus);
  outline-offset: -1px;
}
</style>
