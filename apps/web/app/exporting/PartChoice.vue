<script setup lang="ts">
import type { Id } from '@zukumi/model';
import { partsFor, type Contents, type Part } from './choices';

/** Which part of the board counts, and which frames if they are the choice. */
const { contents, titles } = defineProps<{
  contents: Contents;
  /** Of the frames, in their order. */
  titles: readonly string[];
}>();
const part = defineModel<Part>('part', { required: true });
const frames = defineModel<Id[]>('frames', { required: true });

const text = useText();
const partItems = computed(() =>
  partsFor(contents).map((value) => ({
    value,
    label: text(`exporting.parts.${value}`, { count: contents.selection.length }),
  })),
);
const frameItems = computed(() =>
  contents.frames.map((value, index) => ({ value, label: titles[index] ?? '' })),
);
const hasAllFrames = computed({
  get: () =>
    frames.value.length === contents.frames.length ||
    (frames.value.length === 0 ? false : 'indeterminate'),
  set: (isWanted) => {
    frames.value = isWanted === true ? [...contents.frames] : [];
  },
});
</script>

<template>
  <URadioGroup v-model="part" :legend="text('exporting.part')" :items="partItems" />
  <fieldset v-if="part === 'frames'" class="flex flex-col gap-2 ps-6">
    <legend class="mb-2 text-small">{{ text('exporting.frames') }}</legend>
    <UCheckbox
      v-if="contents.frames.length > 1"
      v-model="hasAllFrames"
      :label="text('exporting.allFrames')"
    />
    <UCheckboxGroup v-model="frames" class="max-h-48 overflow-y-auto" :items="frameItems" />
  </fieldset>
</template>
