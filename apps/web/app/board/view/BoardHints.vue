<script setup lang="ts">
import AppIcon from '~/look/AppIcon.vue';
import type { BoardCore } from './core';

/** What the person should know above the toolbar. */
const { core } = defineProps<{ core: BoardCore }>();
const { board, mayComment, isFull } = toRefs(core.props);
const { text, placeText } = core.tellers;
const { engineState, isSelectingSeveral } = core.state;
const { hasRight, isWaiting } = core.habits;
const { ended } = core.phase;
const { pictures } = core.contents;
const { grid, room } = core.movable;
const { endSeveral } = core.several;
const { heldPerson } = core.assigning;
const { letGo } = core.holding;
const { act } = core.act;
const { PictureStatus, SeveralHint, HeldHint, GridBar, RoomBar } = core.parts;
</script>

<template>
  <p
    v-if="engineState?.graphics === 'unavailable'"
    role="alert"
    class="floating pointer-events-auto mb-3 max-w-md px-4 py-2 text-small"
  >
    {{ text('board.graphicsMissing') }}
  </p>
  <p v-if="isWaiting && !ended && !isFull" class="floating mb-3 max-w-96 px-4 py-2 text-small">
    {{ text('board.visitWaits') }}
  </p>
  <p v-if="!hasRight && !ended && !isFull" class="floating mb-3 max-w-96 px-4 py-2 text-small">
    {{
      text(mayComment ? 'board.commentOnly' : 'board.viewOnly', {
        name: placeText.contact(board.place),
      })
    }}
  </p>
  <div :ref="core.elements.several" class="mb-3 empty:hidden">
    <HeldHint v-if="heldPerson" :name="heldPerson.name" @done="letGo" />
    <SeveralHint v-else-if="isSelectingSeveral" @done="endSeveral" />
  </div>
  <PictureStatus
    class="mb-3"
    :uploads="pictures.uploads.value"
    :preparing="pictures.preparing.value"
    @retry="pictures.retry"
    @discard="pictures.discard"
  />
  <RoomBar
    v-if="room.chosen.value"
    class="pointer-events-auto mb-3"
    :room="room.chosen.value"
    @turn="room.turn"
    @widen="room.widen"
    @confirm="room.confirm"
    @cancel="room.cancel"
  />
  <GridBar
    v-if="grid.columns.value !== null"
    class="pointer-events-auto mb-3"
    :columns="grid.columns.value"
    :most="grid.most.value"
    @choose="grid.choose"
    @confirm="grid.confirm"
    @cancel="grid.cancel"
  />
  <button
    v-if="typeof engineState?.contentDirection === 'number'"
    type="button"
    class="floating pointer-events-auto mb-3 flex min-h-11 items-center gap-3 px-4 text-label"
    @click="act({ type: 'show_all' })"
  >
    <AppIcon name="arrow" :style="{ rotate: `${engineState.contentDirection}rad` }" />
    {{ text('board.backToContent') }}
  </button>
</template>
