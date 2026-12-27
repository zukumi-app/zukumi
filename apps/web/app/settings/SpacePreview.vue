<script setup lang="ts">
import { hasToolNames, toolsFor } from '~/toolbar/chosen-tools';
import type { SettingValues } from './setting-list';

/** A small picture of the board that follows every change. */
const { preferences } = defineProps<{ preferences: SettingValues }>();
/** There is no room for more. */
const mostTools = 6;

const tools = computed(() =>
  Math.min(mostTools, toolsFor(preferences.level, preferences.tools).length),
);
const hasNames = computed(() => hasToolNames(preferences.toolbarLabels, preferences.level));

const isUpright = computed(() => ['left', 'right'].includes(preferences.toolbarSide));
const isZoomLeft = computed(() => {
  const { toolbarSide, handedness } = preferences;
  return toolbarSide === 'right' || (toolbarSide !== 'left' && handedness === 'left');
});
const paper = computed(() => (preferences.notePaper === 'raised' ? 'raised' : 'shadow-xs'));
const toolSize = { small: 'size-1.5', medium: 'size-2', large: 'size-3' } as const;
</script>

<template>
  <!-- A picture in which the colours are the content. -->
  <div
    class="overflow-hidden rounded-md border border-line bg-canvas forced-color-adjust-none"
    aria-hidden="true"
  >
    <div class="h-4 bg-ground" />
    <div class="relative h-36">
      <span class="absolute start-[28%] top-10 size-10 rounded-note bg-note-straw" :class="paper" />
      <span class="absolute start-[52%] top-12 size-10 rounded-note bg-note-mint" :class="paper" />
      <svg
        v-if="preferences.showOtherPointers"
        class="absolute start-[70%] top-20 size-4 fill-active stroke-ink"
        viewBox="0 0 20 20"
      >
        <path d="M5 3.8l3.4 11.8 2.2-4.9 4.9-2.2z" />
      </svg>
      <div
        class="absolute flex gap-1.5 rounded-sm bg-raised p-1.5 shadow-xs"
        :class="[
          {
            bottom: 'bottom-2 left-1/2 -translate-x-1/2',
            top: 'top-2 left-1/2 -translate-x-1/2',
            left: 'top-1/2 left-2 -translate-y-1/2',
            right: 'top-1/2 right-2 -translate-y-1/2',
          }[preferences.toolbarSide],
          { 'flex-col': isUpright, 'opacity-40': preferences.toolbarHides },
        ]"
      >
        <span v-for="tool in tools" :key="tool" class="flex flex-col gap-0.5">
          <span class="rounded-note bg-ink-soft" :class="toolSize[preferences.toolbarSize]" />
          <span v-if="hasNames" class="h-0.5 bg-ink-soft" />
        </span>
      </div>
      <span
        class="absolute bottom-2 h-3 w-8 rounded-note bg-raised shadow-xs"
        :class="isZoomLeft ? 'left-2' : 'right-2'"
      />
    </div>
  </div>
</template>

<style scoped>
/* Lifted at the lower edge, as on the board. */
.raised {
  background-image: linear-gradient(
    to bottom,
    transparent 40%,
    var(--sr-color-shadow-near) 85%,
    transparent
  );
  border-end-end-radius: 40% 8%;
  box-shadow: 3px 5px 6px -1px var(--sr-color-shadow-far);
}
</style>
