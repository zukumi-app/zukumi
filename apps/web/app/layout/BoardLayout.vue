<script setup lang="ts">
import type { Preferences } from '@zukumi/model/service';
import { useCoveredHeight } from '~/look/use-covered-height';
import { baseOf, gridOf, sideAt, slotsFor, type ToolbarSide } from './slots';

/** Places everything that floats above the board, so that nothing covers anything else. */
const { size, side, handedness, hasToolbar, gained } = defineProps<{
  /** Of the canvas. */
  size: { readonly width: number; readonly height: number };
  side: ToolbarSide;
  handedness: Preferences['handedness'];
  /** On touch screens the bar for writing takes the place of the toolbar. */
  hasToolbar: boolean;
  /** Height a panel at the side takes from the row of the toolbar, where nothing is in its way. */
  gained: number;
}>();
const emit = defineEmits<{
  dock: [side: ToolbarSide];
  /** Everything stands somewhere else now, without a change of any size. */
  scrolled: [];
}>();
defineSlots<{
  toolbar: (props: { side: ToolbarSide; canMove: boolean; grab: () => void }) => unknown;
  strip: () => unknown;
  hints: () => unknown;
  invitation: () => unknown;
  zoom: (props: { isColumn: boolean; isPhone: boolean; side: 'left' | 'right' }) => unknown;
  panel: () => unknown;
}>();

const covered = useCoveredHeight();
const root = useTemplateRef<HTMLElement>('root');
const plan = computed(() => slotsFor({ width: size.width, side, handedness }));
const grid = computed(() => gridOf(plan.value));
const base = computed(() => baseOf(plan.value));

const panelStyle = computed(() => {
  const { side: edge, panel } = plan.value;
  if (panel === 'sheet') return { marginBlockEnd: `${String(covered.value)}px` };
  if (gained === 0 || edge === 'left' || edge === 'right') return {};
  return {
    maxBlockSize: `calc(100% + ${String(gained)}px)`,
    [edge === 'top' ? 'marginBlockStart' : 'marginBlockEnd']: `${String(-gained)}px`,
  };
});

/** The toolbar has every column to itself. */
const isAcross = computed(() => plan.value.side === 'top' || plan.value.isZoomUp);

const targets = ['bottom', 'left', 'right', 'top'] as const;
const isDragging = shallowRef(false);
const target = shallowRef<ToolbarSide | null>(null);

function follow(event: PointerEvent): void {
  // Let go where the page did not hear of it, for example outside the window.
  if (event.buttons === 0) {
    drop();
    return;
  }
  const box = root.value?.getBoundingClientRect();
  if (box === undefined) return;
  target.value = sideAt({ x: event.clientX - box.x, y: event.clientY - box.y }, box);
}

function grab(): void {
  isDragging.value = true;
  globalThis.addEventListener('pointermove', follow);
  globalThis.addEventListener('pointerup', drop);
  globalThis.addEventListener('pointercancel', release);
  globalThis.addEventListener('keydown', cancel, { capture: true });
}

function release(): void {
  isDragging.value = false;
  target.value = null;
  globalThis.removeEventListener('pointermove', follow);
  globalThis.removeEventListener('pointerup', drop);
  globalThis.removeEventListener('pointercancel', release);
  globalThis.removeEventListener('keydown', cancel, { capture: true });
}

function drop(): void {
  const chosen = target.value;
  release();
  if (chosen !== null && chosen !== plan.value.side) emit('dock', chosen);
}

function cancel(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  event.stopPropagation();
  release();
}

/** With the next picture. Firefox warns about places that change within the event itself. */
function tellScrolled(): void {
  requestAnimationFrame(() => {
    emit('scrolled');
  });
}

onBeforeUnmount(release);
</script>

<template>
  <div ref="root" class="pointer-events-none absolute inset-0">
    <!--
      Left and right mean the sides of the screen in every language. Only the texts keep their direction.
      No stop of its own for Tab, which Firefox gives to whatever scrolls.
    -->
    <div
      class="places absolute inset-3 grid rtl:[direction:ltr]"
      :style="grid"
      tabindex="-1"
      @scroll.passive.self="tellScrolled"
    >
      <div
        class="part @container/strip w-[800px] max-w-full justify-self-center pb-3 [grid-area:strip] rtl:[direction:rtl]"
        data-strip-room
      >
        <slot name="strip" />
      </div>
      <div
        class="flex flex-col items-center justify-self-center [grid-area:hints] rtl:[direction:rtl]"
      >
        <slot name="hints" />
      </div>
      <div :class="plan.isBaseApart ? 'grid [grid-area:base]' : 'contents'" :style="base">
        <div
          class="flex [grid-area:toolbar] rtl:[direction:rtl]"
          :class="[
            {
              bottom: 'flex-col items-center gap-3 self-end pt-3',
              top: 'flex-col items-center pb-3',
              left: 'items-center self-center pe-3 rtl:ps-3 rtl:pe-0',
              right: 'items-center self-center ps-3 rtl:ps-0 rtl:pe-3',
            }[plan.side],
            isAcross ? 'across' : 'min-w-0 max-w-full',
            { 'justify-self-center': plan.side === 'bottom', 'pointer-coarse:hidden': !hasToolbar },
          ]"
        >
          <slot name="toolbar" :side="plan.side" :can-move="plan.panel !== 'sheet'" :grab="grab" />
          <!-- Stands above the toolbar, but Tab leads to the tools first. -->
          <div v-if="plan.side === 'bottom'" class="-order-1 empty:hidden">
            <slot name="invitation" />
          </div>
        </div>
        <div
          v-if="plan.side !== 'bottom'"
          class="flex justify-center self-end pt-3 [grid-area:invitation] rtl:[direction:rtl]"
        >
          <slot name="invitation" />
        </div>
        <div
          class="[grid-area:zoom]"
          :class="[
            plan.zoom === 'left' ? 'justify-self-start pe-3' : 'justify-self-end ps-3',
            plan.isZoomUp ? 'self-start' : 'self-end pt-3',
            { 'zoom-row': plan.panel === 'sheet' },
          ]"
        >
          <slot
            name="zoom"
            :is-column="plan.isZoomUp"
            :is-phone="plan.panel === 'sheet'"
            :side="plan.zoom"
          />
        </div>
      </div>
      <div
        class="part panel z-20 flex min-h-0 flex-col [grid-area:panel] rtl:[direction:rtl]"
        :class="{
          'panel-width max-h-full justify-self-start pe-3 rtl:ps-3 rtl:pe-0': plan.panel === 'left',
          'panel-width max-h-full justify-self-end ps-3 rtl:ps-0 rtl:pe-3': plan.panel === 'right',
          'max-h-[60dvh]': plan.panel === 'sheet',
          'pt-3': plan.panel === 'sheet',
        }"
        :style="panelStyle"
      >
        <slot name="panel" />
      </div>
    </div>
    <template v-if="isDragging">
      <div
        v-for="place in targets"
        :key="place"
        class="target absolute rounded-lg border-2 border-dashed border-edge bg-raised opacity-80"
        :class="[place, { 'border-active bg-active': place === target }]"
      />
    </template>
  </div>
</template>

<style scoped>
/* A low window has no room for all bars at once, so they scroll together. Over the board nothing changes. */
@media (height < 400px) {
  .places {
    overflow: hidden auto;
    inset: 0;
    padding: var(--zk-spacing-3);
    scroll-padding: var(--zk-spacing-3);
    scrollbar-width: none;
  }

  /* As high as what is left below the header with 400 % zoom, so that its list stays usable. */
  .places:has(> .panel > :not(:empty)) {
    --least-panel-height: 176px;
  }

  .panel {
    min-block-size: var(--least-panel-height);
  }

  /* Larger than what shows. So it counts as covered at the top, and objects come to lie below it. */
  .zoom-row {
    display: grid;
    min-block-size: 48px;
    min-inline-size: 160px;
  }
}

/* Takes the width there is, but never asks for more. Otherwise a long toolbar widens the grid. */
.across {
  inline-size: 0;
  min-inline-size: 100%;
}

/* Without content a part takes no space, not even its distance to the others. */
.part:has(> :only-child:empty) {
  display: none;
}

.panel-width {
  inline-size: calc(var(--zk-component-panel-width) + 12px);
}

/* Each target is as deep as the area that accepts the toolbar. */
.target {
  inset: 12px;
}

.target.bottom {
  inset-block-start: auto;
  block-size: 72px;
  margin-inline: 96px;
}

.target.top {
  inset-block-end: auto;
  block-size: 72px;
  margin-inline: 96px;
}

.target.left {
  right: auto;
  inline-size: 72px;
  margin-block: 96px;
}

.target.right {
  left: auto;
  inline-size: 72px;
  margin-block: 96px;
}
</style>
