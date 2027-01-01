<script setup lang="ts">
import type { ExportPurpose } from '~/exporting/choices';
import { useLaterParts } from '~/loading/use-later-parts';
import SlideShade from '~/presentation/SlideShade.vue';
import SlideSurface from '~/presentation/SlideSurface.vue';
import { can } from '@zukumi/model';
import { currentMe } from '~/session/session';
import { openCore } from './view/core';
import BoardFrame from './view/BoardFrame.vue';
import type { BoardEvents, BoardProps, LaserSwitch } from './view/types';
import type { DocumentView, Point, Rect } from '@zukumi/model';
import type { ThreadAnchor } from '@zukumi/model/service';

const props = withDefaults(defineProps<BoardProps>(), { pins: () => [], slide: null });
const emit = defineEmits<BoardEvents>();
const isUnsavedOpen = defineModel<boolean>('unsaved', { default: false });
const isHelpOpen = defineModel<boolean>('help', { default: false });
const exporting = defineModel<ExportPurpose | null>('exporting', { default: null });
const isClosing = defineModel<boolean>('closing', { default: false });
const isFrameListOpen = defineModel<boolean>('frameList', { default: false });
const isOutlineOpen = defineModel<boolean>('outline', { default: false });
const isSearchOpen = defineModel<boolean>('searching', { default: false });
defineSlots<{
  strip?: (props: {
    /** Null while nobody may point with it. */
    laser: LaserSwitch | null;
  }) => unknown;
  /** Beside the content, at most one at a time. */
  panel?: (props: {
    /** The board as it is now. */
    viewNow: () => DocumentView | null;
  }) => unknown;
  /** Over the canvas, at a place that moves with the board. */
  card?: (props: {
    tipOf: (anchor: ThreadAnchor) => Point | null;
    /** Not covered by a panel. */
    area: Rect;
    /** The board as it is now. */
    viewNow: () => DocumentView | null;
    isEnded: boolean;
  }) => unknown;
}>();

const later = useLaterParts();
const core = openCore(
  props,
  emit,
  {
    isUnsavedOpen,
    isHelpOpen,
    exporting,
    isClosing,
    isFrameListOpen,
    isOutlineOpen,
    isSearchOpen,
  },
  later,
);
const { text } = core.tellers;
const { canvasSize } = core.elements;
const {
  engineState,
  hidingTurn,
  ownHidden,
  menu,
  informing,
  assigning,
  measuringAt,
  deleting,
  isMoving,
  reported,
  isPaletteOpen,
} = core.state;
const { ended, isEndShown } = core.phase;
const { isAreaOpen } = core.exports;
const { templates } = core.contents;
const { clearing, cropped } = core.movable;
const { connecting, ballot } = core.connecting;
const { barBounds, gripBounds } = core.bar;
const { commandContext } = core.commands;
const { closeTemplates, closePalette, actFromPalette, insertFromPalette } = core.palette;
const { boardView } = core.objects;
/** Always the same one, so that a change on the board alone draws nothing beside it again. */
const viewNow = (): DocumentView | null => boardView.value;
const { rememberClick, written } = core.click;
const { ownInput } = core.acting;
const { right } = core.arranging;
const { returnFocus } = core.places;
const { roundRect } = core.search;
const { tipOf } = core.comments;
const { freeArea } = core.room;
const { onCanvasClick, cropSelected } = core.presses;
const { laser } = core.pointers;
const { heightBelow, followCaret } = core.keyboardRoom;
const { shownSlide, slideArea } = core.slide;
const {
  RoundArea,
  HiddenParts,
  SelectionArea,
  WritingBars,
  ObjectMenus,
  BoardWindows,
  CommandPalette,
  TemplateDialog,
} = core.parts;
const hasObjectMenu = computed(() =>
  [
    menu.value,
    informing.value,
    assigning.value,
    connecting.offer.value,
    connecting.search.value,
    measuringAt.value,
    deleting.value,
    clearing.value,
    cropped.value,
  ].some((shown) => shown !== null),
);
const hasWindow = computed(
  () =>
    isClosing.value ||
    exporting.value !== null ||
    isMoving.value ||
    reported.value !== null ||
    isHelpOpen.value ||
    isUnsavedOpen.value ||
    ended.value !== null,
);

defineExpose({ ...core.handle.handle, ...core.lookups.lookups });
</script>

<template>
  <!-- Clipped and not only hidden, so that no browser scrolls it to bring something into sight. -->
  <div
    class="relative min-h-0 flex-1 overflow-clip bg-canvas"
    :data-list-only="engineState?.graphics === 'unavailable' ? '' : undefined"
  >
    <!-- What lies over the board leaves nothing behind it that could take the focus. -->
    <div class="contents" :inert="isCovered || isEndShown">
      <div
        :ref="core.elements.host"
        class="board-canvas absolute inset-0"
        data-area="canvas"
        :lang="board.language"
        @pointerdown.capture="rememberClick"
        @pointerup.capture="rememberClick"
        @click="onCanvasClick"
        @dblclick="cropSelected"
        @wheel.passive="ownInput.scrolled()"
      />
    </div>
    <div class="contents" :inert="isCovered || isEndShown || isAreaOpen">
      <RoundArea
        v-if="roundRect && engineState"
        :rect="roundRect"
        :view="engineState.view"
        :canvas="canvasSize"
      />
      <HiddenParts
        v-if="boardView && engineState"
        :ref="core.state.hiddenParts"
        :board="board.id"
        :own="currentMe?.person.id ?? null"
        :may-name="incognito === null"
        :shared="boardView"
        :view="engineState.view"
        :canvas="canvasSize"
        :turn="hidingTurn"
        :may-hide="mayHide"
        :may-see-all="can(right, 'manage_access')"
        :is-presenting="slide !== null || !isWorkshopKnown"
        @preview="core.desk?.preview('hidden', $event)"
        @own="ownHidden = $event"
        @unfocused="returnFocus"
      />
      <SlideShade
        v-if="shownSlide !== null && engineState"
        :rect="slideArea"
        :view="engineState.view"
        :canvas="canvasSize"
      />
      <SlideSurface
        v-if="shownSlide !== null && isFull && laser?.isOn !== true"
        @turn="emit('turn', $event)"
      />
      <div
        :ref="core.elements.page"
        class="writing-page pointer-events-none absolute inset-0 overflow-hidden"
        :style="{ bottom: `${heightBelow}px` }"
        @scroll="followCaret"
        @keydown="ownInput.typed()"
        @input="ownInput.typed()"
      />

      <p
        v-if="engineState?.graphics === 'restoring'"
        role="alert"
        class="floating absolute top-1/2 left-1/2 max-w-md -translate-1/2 p-4"
      >
        {{ text('board.graphicsRestoring') }}
      </p>

      <SelectionArea v-if="barBounds || gripBounds || ballot.bounds.value" :core="core" />
      <BoardFrame :core="core">
        <template #strip="{ laser: pointer }">
          <slot name="strip" :laser="pointer" />
        </template>
        <template #panel>
          <slot name="panel" :view-now="viewNow" />
        </template>
      </BoardFrame>
    </div>
    <div class="contents" :inert="isEndShown || isAreaOpen">
      <slot
        name="card"
        :tip-of="tipOf"
        :area="freeArea"
        :view-now="viewNow"
        :is-ended="ended !== null"
      />
    </div>
    <div class="contents" :inert="isCovered || isEndShown || isAreaOpen">
      <WritingBars v-if="written" :core="core" />
      <ObjectMenus v-if="hasObjectMenu" :core="core" />
    </div>
    <BoardWindows v-if="hasWindow" :core="core" />
    <CommandPalette
      v-if="isPaletteOpen"
      :context="commandContext"
      @act="actFromPalette"
      @insert="insertFromPalette"
      @close="closePalette"
    />
    <TemplateDialog v-if="templates.isOpen.value" :use="templates.insert" @close="closeTemplates" />
  </div>
</template>
