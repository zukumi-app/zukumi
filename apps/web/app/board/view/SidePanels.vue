<script setup lang="ts">
import type { BoardCore } from './core';

/** What stands beside the content, at most one at a time. */
const { core } = defineProps<{ core: BoardCore }>();
defineSlots<{ default?: () => unknown }>();
const { board } = toRefs(core.props);
const { isFrameListOpen, isOutlineOpen, isSearchOpen } = core.models;
const { revision } = core.state;
const { mayProtect } = core.habits;
const { boardView, shownDesk } = core.objects;
const { inserting } = core.inserting;
const { undoOffer } = core.undoing;
const { arranging } = core.arranging;
const { lastQuery, mayReplace, describeFound } = core.search;
const { ListPanel, BoardSearch, ObjectPanels } = core.parts;
</script>

<template>
  <ListPanel
    v-if="inserting.list.value !== null"
    :key="inserting.list.value"
    :initial="inserting.list.value"
    @typed="inserting.rememberList"
    @preview="inserting.previewList"
    @insert="inserting.confirmList"
    @close="inserting.closeList"
  />
  <BoardSearch
    v-else-if="isSearchOpen && shownDesk && arranging.mode.value === null"
    :ref="core.search.boardSearch"
    :board="board.id"
    :desk="shownDesk"
    :revision="revision"
    :last="lastQuery"
    :may-replace="mayReplace"
    :may-protect="mayProtect"
    :describe="describeFound"
    @ask="lastQuery = $event"
    @offer-undo="undoOffer.show($event)"
    @close="isSearchOpen = false"
  />
  <ObjectPanels
    v-else-if="arranging.mode.value !== null || ((isFrameListOpen || isOutlineOpen) && boardView)"
    :core="core"
  />
  <slot v-else />
</template>
