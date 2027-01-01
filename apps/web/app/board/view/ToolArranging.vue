<script setup lang="ts">
import { showNotice } from '~/notice/notices';
import { isShownOn } from '~/settings/setting-list';
import { startArranging } from '~/toolbar/arranging';
import { toolsFor } from '~/toolbar/chosen-tools';
import type { BoardCore } from './core';

/** Adds, moves and removes tools right at the toolbar. Shows nothing itself. */
const { core } = defineProps<{ core: BoardCore }>();
defineSlots<{ default?: () => unknown }>();
const { arrangement, showsAllTools } = core.toolbar;
const { savePreference } = core.choices;
const text = useText();

/** Tools of a workshop are not a choice of the person. */
const mayArrange = computed(
  () =>
    isShownOn('tools', core.habits.level.value) &&
    (core.props.phaseTools === null || core.props.leadsRound || showsAllTools.value),
);

function change(tools: readonly string[]): void {
  const before = arrangement.value.tools;
  savePreference({ tools: [...tools] });
  showNotice({
    text: text('insert.barChanged'),
    action: {
      label: text('common.undo'),
      run: () => {
        savePreference({ tools: before === null ? null : [...before] });
      },
    },
  });
}

watch(
  [core.elements.toolbar, mayArrange],
  ([area, isAllowed], _before, onCleanup) => {
    if (area === null || !isAllowed) return;
    onCleanup(
      startArranging({
        area,
        chosen: () => toolsFor(arrangement.value.tools).map(({ name }) => name),
        change,
        hold: core.toolbarPlace.holdToolbar,
      }),
    );
  },
  { immediate: true },
);
</script>

<template><slot /></template>

<style>
[data-arranging] [role='toolbar'] [data-tool] {
  cursor: grab;
  outline: 1px dashed var(--zk-color-ink-soft);
  outline-offset: -2px;
}

[data-arranging] [role='group'] [data-tool] {
  cursor: copy;
}
</style>
