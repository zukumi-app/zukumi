<script setup lang="ts">
import { limits, type DocumentView, type Operation } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import MeantPeople from '~/people/MeantPeople.vue';
import BarPopover from '~/selection/BarPopover.vue';
import {
  addLabel,
  hasLabel,
  labelsOnBoard,
  mostLabels,
  removeLabel,
  sharedLabels,
  suggestedLabels,
  type Labelled,
} from './labels';

/** Labels of the selected notes and cards. Those of the board are offered while typing. */
const { objects, view, side } = defineProps<{
  objects: readonly Labelled[];
  view: DocumentView;
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{ change: [operations: Operation[]] }>();
const text = useText();

const shownSuggestions = 6;
const typed = shallowRef('');
const isFull = shallowRef(false);

const present = computed(() => sharedLabels(objects));
/** Depends on the objects, because they change with every label that is added. */
const known = computed(() => {
  toValue(() => objects);
  return labelsOnBoard(view);
});
const suggestions = computed(() =>
  suggestedLabels(known.value, present.value, typed.value).slice(0, shownSuggestions),
);

function add(label: string): void {
  if (label.trim() === '') return;
  const operations = addLabel(objects, label, known.value, () => crypto.randomUUID());
  isFull.value = operations.length === 0 && !hasLabel(present.value, label);
  typed.value = '';
  if (operations.length > 0) emit('change', operations);
}
</script>

<template>
  <BarPopover :label="text('notes.label.button')" :side="side" starts-in-field>
    <template #button><AppIcon name="label" /></template>
    <ul v-if="present.length > 0" class="flex flex-wrap gap-2">
      <li v-for="label in present" :key="label" class="label">
        <span class="truncate"
          ><bdi>{{ label }}</bdi></span
        >
        <button
          type="button"
          class="remove"
          :aria-label="text('notes.label.remove', { label })"
          @click="emit('change', removeLabel(objects, label))"
        >
          <AppIcon name="close" />
        </button>
      </li>
    </ul>
    <form @submit.prevent="add(typed)">
      <UFormField
        :label="text('notes.label.add')"
        :help="text('notes.label.hint', { most: limits.labelCharacters })"
        :error="isFull && text('notes.label.tooMany', { most: mostLabels })"
      >
        <UInput v-model="typed" :maxlength="limits.labelCharacters" class="w-full" />
      </UFormField>
    </form>
    <MeantPeople :typed="typed" :objects="objects" @assigned="typed = ''" />
    <div
      v-if="suggestions.length > 0"
      role="group"
      :aria-label="text('notes.label.suggestions')"
      class="flex flex-wrap gap-2"
    >
      <UButton
        v-for="label in suggestions"
        :key="label"
        color="neutral"
        variant="outline"
        size="md"
        class="max-w-full"
        :label="label"
        @click="add(label)"
      />
    </div>
  </BarPopover>
</template>

<style scoped>
.label {
  align-items: center;
  background: var(--zk-color-hover);
  border-radius: var(--zk-rounded-sm);
  display: flex;
  max-inline-size: 100%;
  padding-inline-start: 10px;
}

.remove {
  block-size: 32px;
  display: grid;
  inline-size: 32px;
  place-items: center;
}

@media (pointer: coarse) {
  .remove {
    block-size: 44px;
    inline-size: 44px;
  }
}
</style>
