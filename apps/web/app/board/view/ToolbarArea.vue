<script setup lang="ts">
import { currentMe } from '~/session/session';
import BoardToolbar from '~/toolbar/BoardToolbar.vue';
import type { ToolbarSide } from '~/layout/slots';
import type { BoardCore } from './core';

/** The toolbar in its place. */
const { core, side, canMove, grab } = defineProps<{
  core: BoardCore;
  side: ToolbarSide;
  canMove: boolean;
  grab: () => void;
}>();
const { phaseTools, leadsRound, mayComment } = toRefs(core.props);
const { isHelpOpen, isOutlineOpen } = core.models;
const { engineState, eraser, isShapePickerOpen } = core.state;
const { defaults, level } = core.habits;
const { mayEdit } = core.phase;
const { arrangement, showsAllTools, toolsets } = core.toolbar;
const { isToolbarShown, holdToolbar } = core.toolbarPlace;
const { insertTemplate } = core.contents;
const { inserting } = core.inserting;
const { undo, redo } = core.undoing;
const { saveDefaults, savePreference } = core.choices;
const { chooseShape, choosePen, placeShape } = core.tools;
const { chooseFromToolbar, toggleInserting } = core.pointing;
const { cancelTool, dragFromToolbar } = core.several;
const { placeAtCenter } = core.placing;
const { commandContext } = core.commands;
const { act } = core.act;
const { isAreaOpen } = core.exports;
const { commentHere } = core.comments;
const { barFocus, holdBar } = core.room;
</script>

<template>
  <div
    :ref="core.elements.toolbar"
    class="max-w-full"
    :class="[isToolbarShown ? '*:*:pointer-events-auto' : 'opacity-0', { invisible: isAreaOpen }]"
    :data-away="isToolbarShown ? undefined : ''"
    @click="barFocus.onClick"
    @focusin="holdBar"
    @focusout="holdToolbar(false)"
  >
    <BoardToolbar
      v-if="(mayEdit || mayComment) && engineState && defaults"
      v-model:picker="isShapePickerOpen"
      :state="engineState"
      :level="level"
      :side="side"
      :size="arrangement.toolbarSize"
      :labels="arrangement.toolbarLabels"
      :chosen-tools="arrangement.tools"
      :phase-tools="leadsRound || showsAllTools ? null : phaseTools"
      :toolsets="toolsets"
      :can-move="canMove"
      :defaults="defaults"
      :use-template="insertTemplate"
      :recent-shapes="currentMe?.preferences.recentShapes ?? []"
      :context="commandContext"
      :is-outline-open="isOutlineOpen"
      :menu="inserting.menu.value"
      :eraser="eraser"
      @comment="commentHere"
      @room="act({ type: 'make_room' })"
      @choose="chooseFromToolbar"
      @place="placeAtCenter"
      @drag="dragFromToolbar"
      @choose-shape="chooseShape"
      @place-shape="placeShape"
      @change="saveDefaults"
      @cancel="cancelTool"
      @pen="choosePen"
      @erase="eraser = $event"
      @more="toggleInserting"
      @insert="inserting.insert"
      @link="inserting.insertLink"
      @sticker="inserting.insertSticker"
      @undo="undo"
      @redo="redo"
      @outline="act({ type: 'outline' })"
      @help="isHelpOpen = true"
      @grab="grab"
      @all-tools="showsAllTools = true"
      @tools="savePreference({ tools: [...$event] })"
      @dock="savePreference({ toolbarSide: $event })"
    />
  </div>
</template>
