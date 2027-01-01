<script setup lang="ts">
import BoardLayout from '~/layout/BoardLayout.vue';
import AppIcon from '~/look/AppIcon.vue';
import { hasToolNames } from '~/toolbar/chosen-tools';
import ZoomBar from '~/zoom/ZoomBar.vue';
import BoardHints from './BoardHints.vue';
import SidePanels from './SidePanels.vue';
import ToolbarArea from './ToolbarArea.vue';
import type { LaserSwitch } from './types';
import type { BoardCore } from './core';

/** The bars and panels around the canvas. */
const { core } = defineProps<{ core: BoardCore }>();
defineSlots<{
  strip?: (props: {
    /** Null while nobody may point with it. */
    laser: LaserSwitch | null;
  }) => unknown;
  panel?: () => unknown;
}>();
const { isFrameListOpen } = core.models;
const { text } = core.tellers;
const { canvasSize, measure } = core.elements;
const { engineState, isMapOpen } = core.state;
const { wheel, notePaper, level } = core.habits;
const { arrangement } = core.toolbar;
const { inserting, hasOffers } = core.inserting;
const { gained, isPanelAway } = core.offers;
const { written } = core.click;
const { startState, changeStart } = core.acting;
const { savePreference } = core.choices;
const { act } = core.act;
const { attachMap } = core.frameList;
const { barFocus } = core.room;
const { laser } = core.pointers;
const { shownDesk } = core.objects;
const { MiniMap, ZoomMenu } = core.parts;
</script>

<template>
  <!-- Without a width it would stand there for a moment as on a phone. -->
  <BoardLayout
    v-if="canvasSize.width > 0"
    :size="canvasSize"
    :side="arrangement.toolbarSide"
    :handedness="arrangement.handedness"
    :has-toolbar="written === null"
    :gained="gained"
    @dock="savePreference({ toolbarSide: $event })"
    @scrolled="measure"
  >
    <template #strip>
      <div
        :ref="core.elements.strip"
        class="mx-auto flex w-fit max-w-full flex-col items-center gap-2 *:pointer-events-auto empty:hidden"
      >
        <slot name="strip" :laser="laser" />
      </div>
    </template>
    <template #hints>
      <BoardHints :core="core" />
    </template>
    <template #invitation>
      <div v-if="hasOffers" class="pointer-events-auto flex flex-wrap justify-center gap-2">
        <UButton color="neutral" variant="outline" @click="inserting.insert('template')">
          <AppIcon name="template" />
          {{ text('insert.template') }}
        </UButton>
        <UButton color="neutral" variant="outline" @click="inserting.insert('list')">
          <AppIcon name="notes" />
          {{ text('insert.list') }}
        </UButton>
      </div>
    </template>
    <template #toolbar="{ side, canMove, grab }">
      <ToolbarArea :core="core" :side="side" :can-move="canMove" :grab="grab" />
    </template>
    <template #zoom="{ isColumn, isPhone, side }">
      <div
        :ref="core.elements.zoomBar"
        class="flex gap-3"
        :class="[
          isColumn || 'flex-col',
          side === 'left' || isPhone ? 'items-start' : 'items-end',
          // The button of a phone keeps its place when the map appears.
          isPhone && ['justify-end', { 'flex-row-reverse': side === 'left' }],
        ]"
        @click="barFocus.onClick"
        @focusin="barFocus.onFocusin"
      >
        <MiniMap v-if="isMapOpen && shownDesk && !core.props.isFull" :attach="attachMap" />
        <ZoomBar
          v-if="engineState"
          :zoom="engineState.view.zoom"
          :size="arrangement.toolbarSize"
          :has-names="hasToolNames(arrangement.toolbarLabels, level)"
          :is-column="isColumn"
          :is-phone="isPhone"
          :is-moving="engineState.gesture !== 'none'"
          @step="act({ type: $event === 1 ? 'zoom_in' : 'zoom_out' })"
          @all="act({ type: 'show_all' })"
        >
          <template #menu="{ at, percent, close }">
            <ZoomMenu
              :at="at"
              :percent="percent"
              :wheel="wheel"
              :note-paper="notePaper"
              :is-phone="isPhone"
              :side="side"
              :has-selection="engineState.selection.length > 0"
              :start="startState"
              :has-map="isMapOpen"
              :has-frame-list="isFrameListOpen"
              @act="act({ type: $event })"
              @wheel="savePreference({ wheel: $event })"
              @paper="savePreference({ notePaper: $event })"
              @start="changeStart"
              @close="close"
            />
          </template>
        </ZoomBar>
      </div>
    </template>
    <template #panel>
      <div
        :ref="core.elements.panel"
        class="pointer-events-auto flex min-h-0 flex-col *:min-h-0 *:overflow-y-auto empty:hidden"
        :class="{ invisible: isPanelAway }"
        :data-away="isPanelAway ? '' : undefined"
      >
        <SidePanels :core="core">
          <slot name="panel" />
        </SidePanels>
      </div>
    </template>
  </BoardLayout>
</template>
