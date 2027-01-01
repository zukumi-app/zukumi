<script setup lang="ts">
import { useTitleDraft } from './use-title-draft';

/** The name is always a field, so that renaming needs no mode of its own. */
const { name, isReadOnly } = defineProps<{ name: string; isReadOnly: boolean }>();
const emit = defineEmits<{ rename: [name: string] }>();
const text = useText();
const field = useTemplateRef<HTMLInputElement>('field');
const { draft, isUnsaved, save, discard } = useTitleDraft(
  () => name,
  (wanted) => {
    emit('rename', wanted);
  },
);

function leave(shouldSave: boolean): void {
  if (!shouldSave) discard();
  field.value?.blur();
}

let isEntering = false;

function press(): void {
  isEntering = document.activeElement !== field.value;
}

/** The first click selects the whole name, so that a new one can be typed at once. */
function click(): void {
  const input = field.value;
  if (isEntering && input?.selectionStart === input?.selectionEnd) input?.select();
}

/** Whoever closes or reloads the page also hides it, without leaving the field first. */
function onVisibilityChange(): void {
  if (document.visibilityState === 'hidden') save();
}

onMounted(() => {
  document.addEventListener('visibilitychange', onVisibilityChange);
});
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange);
});
defineExpose({ isUnsaved });
</script>

<template>
  <h1 v-if="isReadOnly" class="truncate px-1.5 text-title">
    <bdi>{{ name }}</bdi>
  </h1>
  <template v-else>
    <h1 class="sr-only">{{ name }}</h1>
    <input
      ref="field"
      v-model="draft"
      type="text"
      maxlength="120"
      class="title w-full truncate rounded-sm border border-transparent bg-transparent px-[5px] text-title hover:border-line"
      :aria-label="text('board.name')"
      @pointerdown="press"
      @click="click"
      @blur="save"
      @keydown.enter="leave(true)"
      @keydown.esc.stop="leave(false)"
    />
  </template>
</template>

<style scoped>
/* As wide as its text, where the browser knows how. */
.title {
  field-sizing: content;
  max-inline-size: 100%;
  min-inline-size: 6ch;
}

/* An outer ring would cover the line below. */
.title:focus-visible {
  outline-offset: -1px;
}

/* Large enough for a finger, while the lines stay as close as before. */
@media (pointer: coarse) {
  .title:not(:focus) {
    margin-block: -10px;
    min-block-size: 44px;
  }
}
</style>
