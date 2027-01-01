<script setup lang="ts">
import type { EngineState, ObjectTemplate, Tool, ToolKind } from '@zukumi/engine';
import { isAvailable, type CommandContext } from '~/commands/command';
import type { ConnectorProps, ShapeVariant, StickerName } from '@zukumi/model';
import type { Level, Preferences, ToolName } from '@zukumi/model/service';
import { buildingBlocks, type BuildingBlock } from '~/insert/building-blocks';
import type { InsertMenu } from '~/insert/use-inserting';
import type { ToolbarSide } from '~/layout/slots';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { useRovingFocus } from '~/look/roving-focus';
import { vTip } from '~/look/tip';
import { provideTooltipSide, type TooltipSide } from '~/look/tooltip-side';
import ShapeOutline from '~/shapes/ShapeOutline.vue';
import { DragOut } from './drag-out';
import { nextWords, useNextLook } from './next-look';
import type { EraserMode } from '~/kinds/stroke/eraser-mode';
import { hasToolNames, toolsFor, toolsOfPhase } from './chosen-tools';
import { useNameRoom } from './name-room';
import { choosingListeners, isByKey, type ToolDrag } from './tool-drag';
import ToolbarHandle from './ToolbarHandle.vue';
import ToolbarOptions from './ToolbarOptions.vue';
import { templatesFrom, type ToolDefaults } from './templates';

const {
  state,
  level,
  side,
  size,
  labels,
  chosenTools,
  phaseTools,
  toolsets,
  canMove,
  room,
  defaults,
  recentShapes,
  menu,
  eraser,
  context,
} = defineProps<{
  state: EngineState;
  /** Tools of a higher level are left out. */
  level: Level;
  side: ToolbarSide;
  size: Preferences['toolbarSize'];
  labels: Preferences['toolbarLabels'];
  /** `null` follows the level. */
  chosenTools: readonly string[] | null;
  /** Only these are shown while a phase of the workshop provides them. */
  phaseTools: readonly ToolName[] | null;
  /** Choices of tools the menu of the handle offers. */
  toolsets: readonly { readonly name: string; readonly tools: readonly string[] }[];
  /** In a narrow window the toolbar stays below. */
  canMove: boolean;
  /** Width of the canvas in CSS pixels. */
  room: number;
  /** What is offered of all that has no place in the bar. */
  menu: InsertMenu | null;
  defaults: ToolDefaults;
  eraser: EraserMode;
  recentShapes: readonly ShapeVariant[];
  /** Decides which tools are there. */
  context: CommandContext;
}>();
const emit = defineEmits<{
  choose: [tool: Tool, keep: boolean];
  /** Enter on a tool puts the object on free space. */
  place: [kind: ToolKind];
  /** Enter on the tool for comments. */
  comment: [];
  /** Enter on the tool for making room. */
  room: [];
  chooseShape: [variant: ShapeVariant];
  placeShape: [variant: ShapeVariant];
  drag: [template: ObjectTemplate, event: PointerEvent];
  change: [defaults: ToolDefaults];
  pen: [pen: 'pen' | 'marker' | 'eraser'];
  erase: [mode: EraserMode];
  more: [];
  insert: [block: BuildingBlock];
  link: [url: string];
  sticker: [sticker: StickerName];
  undo: [];
  redo: [];
  help: [];
  cancel: [];
  /** The handle is being dragged. */
  grab: [];
  dock: [side: ToolbarSide];
  tools: [tools: readonly string[]];
  /** The person wants more than the phase provides. */
  allTools: [];
  /** The person wants to choose the tools of the bar. */
  adjust: [];
}>();
const isPickerOpen = defineModel<boolean>('picker', { required: true });
const text = useText();
const { keysOf, announcedKeysOf } = useKeyNames();
const bar = useTemplateRef<HTMLElement>('bar');
const more = useTemplateRef<HTMLElement>('more');
const offers = useTemplateRef<HTMLElement>('offers');
defineExpose({ offers });
// The handle comes first, but Tab leads to the tools.
const roving = useRovingFocus(bar, 1, '[aria-pressed="true"]');

const tools = computed(() =>
  (phaseTools === null ? toolsFor(chosenTools) : toolsOfPhase(phaseTools))
    .filter((command) => isAvailable(command, context))
    .map(({ name, action, icon }) => ({ command: name, name: action.tool, icon })),
);

const inBar = computed(() => tools.value.map(({ name }) => name));

const isUpright = computed(() => side === 'left' || side === 'right');
const wantsNames = computed(() => hasToolNames(labels, level));
const lacksRoom = useNameRoom(bar, more, () => [
  room,
  side,
  size,
  wantsNames.value,
  context.mayEdit,
  tools.value.map(({ command }) => text(`commands.${command}`)).join(),
]);
/** Names give way to the button for more tools, unless the person always wants them. */
const isTight = computed(
  () => wantsNames.value && labels !== 'always' && !isUpright.value && lacksRoom.value,
);
const hasNames = computed(() => wantsNames.value && !isTight.value);
/** Everything opens towards the board. */
const opens = { bottom: 'top', left: 'right', right: 'left', top: 'bottom' } as const;
const openSide = computed<TooltipSide>(() => opens[side]);
provideTooltipSide(openSide);

const look = useNextLook(() => defaults);
const words = computed(() => nextWords(defaults, text));

const options = useTemplateRef<{ focusShapes: () => void }>('options');
const dragOut = new DragOut<ToolDrag>((take, event) => {
  const template = take();
  if (template !== null) emit('drag', template, event);
});

/** Whether one click or one drag is enough for a new object. */
function creates(tool: Tool): tool is Exclude<ToolKind, 'stroke'> {
  return !['select', 'hand', 'comment', 'eraser', 'stroke', 'room', 'laser'].includes(tool);
}

const isPen = computed(() => state.tool === 'stroke' || state.tool === 'eraser');
const isInMore = computed(() => {
  const chosen = isPen.value ? 'stroke' : state.tool;
  return (
    inBar.value.every((name) => name !== chosen) &&
    buildingBlocks.some(({ name }) => name === chosen)
  );
});

function listenersFor(tool: Tool): object {
  const scrolls = isUpright.value ? 'y' : 'x';
  if (tool === 'stroke') {
    const choosePen = (): void => {
      emit('choose', tool, false);
    };
    return choosingListeners(dragOut, choosePen, scrolls);
  }
  if (!creates(tool)) return {};
  return dragOut.listenersFor(() => templatesFrom(defaults)[tool], scrolls);
}

function choose(tool: Tool, event: MouseEvent): void {
  if (dragOut.hasDragged) return;
  if (tool === 'shape') {
    emit('choose', tool, event.detail > 1);
    if (isByKey(event)) options.value?.focusShapes();
  } else if (isByKey(event)) useAtOnce(tool);
  else emit('choose', tool, event.detail > 1);
}

/** The menu closes with the choice, so the keyboard has to go on in the shapes. */
function insert(block: BuildingBlock, byKey: boolean): void {
  emit('insert', block);
  if (block === 'shape' && byKey) options.value?.focusShapes();
}

function useAtOnce(tool: Tool): void {
  if (creates(tool)) emit('place', tool);
  else if (tool === 'comment') emit('comment');
  else if (tool === 'room') emit('room');
  else emit('choose', tool, false);
}

/** Whoever leaves a menu goes on where it was opened. A panel below stays for the next Escape. */
function leave(event: KeyboardEvent): void {
  const opener = menu === null ? null : more.value;
  if (menu !== null || isPickerOpen.value) event.preventDefault();
  emit('cancel');
  opener?.focus();
}

/** The dialog returns the focus to where it was, so that has to be something that stays. */
function adjust(): void {
  more.value?.focus();
  emit('adjust');
}

function chooseConnector(route: ConnectorProps['route'], event: MouseEvent): void {
  emit('change', { ...defaults, connector: { ...defaults.connector, route } });
  choose('connector', event);
}
</script>

<template>
  <div
    class="relative flex max-w-full items-center gap-3"
    :class="{
      'flex-col': side === 'bottom',
      'flex-col-reverse': side === 'top',
      'flex-row-reverse': side === 'left',
    }"
    @keydown.esc="leave"
  >
    <!--
      Next to an upright toolbar it lies above the board and moves nothing. The toolbar keeps its side
      of the screen in every language, and so does this.
    -->
    <div
      ref="offers"
      class="flex empty:hidden"
      :class="{
        'max-w-full': !isUpright,
        'absolute left-full z-10 mx-3 w-max max-w-[70vw]': side === 'left',
        'absolute right-full z-10 mx-3 w-max max-w-[70vw]': side === 'right',
      }"
    >
      <ToolbarOptions
        ref="options"
        :state="state"
        :menu="menu"
        :is-picker-open="isPickerOpen"
        :defaults="defaults"
        :eraser="eraser"
        :recent-shapes="recentShapes"
        :in-bar="inBar"
        :context="context"
        :drag-out="dragOut"
        @choose-shape="emit('chooseShape', $event)"
        @place-shape="emit('placeShape', $event)"
        @connector="chooseConnector"
        @change="emit('change', $event)"
        @pen="emit('pen', $event)"
        @erase="emit('erase', $event)"
        @insert="insert"
        @link="emit('link', $event)"
        @sticker="emit('sticker', $event)"
        @adjust="adjust"
      />
    </div>
    <div
      ref="bar"
      role="toolbar"
      :aria-label="text('tools.label')"
      :aria-orientation="isUpright ? 'vertical' : 'horizontal'"
      class="bar sized-bar floating flex max-w-full items-center"
      :class="[
        size,
        isUpright ? 'upright flex-col overflow-y-auto' : 'overflow-x-auto',
        { nameless: !wantsNames, tight: isTight },
      ]"
      data-area="toolbar"
      @keydown="roving.onKeydown"
      @focusin="roving.onFocusin"
    >
      <button
        v-for="{ command, name, icon } in tools"
        :key="name"
        v-tip="
          hasNames
            ? null
            : { text: text(`commands.${command}`), keys: keysOf(command), side: openSide }
        "
        :data-tool="name"
        type="button"
        class="tool relative flex shrink-0 flex-col items-center justify-center rounded-md text-tiny hover:bg-hover aria-pressed:bg-active aria-pressed:text-on-active"
        :aria-pressed="state.tool === name || (name === 'stroke' && isPen)"
        :aria-expanded="name === 'shape' ? isPickerOpen : undefined"
        :aria-describedby="name in words ? `next-${name}` : undefined"
        :aria-keyshortcuts="announcedKeysOf(command)"
        v-bind="listenersFor(name)"
        @click="choose(name, $event)"
      >
        <span
          v-if="name === 'note'"
          class="paper"
          :class="{ wide: defaults.note.format === 'wide' }"
          :style="look.note"
        />
        <ShapeOutline
          v-else-if="name === 'shape'"
          :variant="defaults.shape.variant"
          :style="look.shape"
        />
        <AppIcon v-else-if="icon" :name="icon" :style="name === 'text' ? look.text : undefined" />
        <span class="tool-name">{{ text(`commands.${command}`) }}</span>
        <span v-if="state.tool === name && state.toolKept" class="kept">
          <span class="sr-only">{{
            text('tools.kept', { tool: text(`commands.${command}`) })
          }}</span>
        </span>
      </button>
      <UButton
        v-if="phaseTools !== null"
        color="neutral"
        variant="ghost"
        class="shrink-0"
        :label="text('tools.all')"
        @click="emit('allTools')"
      />
      <button
        v-else-if="context.mayEdit"
        ref="more"
        type="button"
        class="tool more flex shrink-0 flex-col items-center justify-center rounded-md text-tiny hover:bg-hover aria-expanded:bg-active aria-expanded:text-on-active aria-[current=true]:bg-active aria-[current=true]:text-on-active"
        :aria-label="text('insert.more')"
        :aria-current="isInMore"
        :aria-expanded="menu !== null"
        @click="emit('more')"
      >
        <AppIcon name="add" />
        <span class="tool-name">{{ text('board.more') }}</span>
      </button>
      <span v-for="(word, name) in words" :id="`next-${name}`" :key="name" class="hidden">{{
        word
      }}</span>
      <span class="divider shrink-0 bg-line" />
      <template v-if="context.mayEdit">
        <BarButton :label="text('tools.undo')" :keys="keysOf('undo')" @click="emit('undo')">
          <AppIcon name="undo" />
        </BarButton>
        <BarButton :label="text('tools.redo')" :keys="keysOf('redo')" @click="emit('redo')">
          <AppIcon name="redo" />
        </BarButton>
      </template>
      <BarButton
        :label="text('tools.help')"
        :keys="keysOf('help')"
        class="max-sm:hidden"
        @click="emit('help')"
      >
        <AppIcon name="help" />
      </BarButton>
      <!-- Stands at the beginning, but Tab leads to the tools first. -->
      <ToolbarHandle
        v-if="canMove"
        :side="side"
        :open-side="openSide"
        :toolsets="toolsets"
        @tools="emit('tools', $event)"
        @grab="emit('grab')"
        @dock="emit('dock', $event)"
      />
    </div>
  </div>
</template>

<style scoped src="./toolbar-frame.css"></style>

<style scoped>
.nameless .tool-name,
.tight .tool-name {
  position: absolute;
  overflow: hidden;
  clip-path: inset(50%);
  block-size: 1px;
  inline-size: 1px;
}

.tool {
  block-size: max(var(--least), var(--tool-height));
  gap: var(--bar-gap);
  min-inline-size: max(var(--least), var(--tool-width));
  padding-inline: calc(var(--bar-gap) * 1.5);
  /* Along the bar a finger scrolls it, across the bar it takes the tool out. */
  touch-action: pan-x;
  user-select: none;
}

/* As high as with names, like the view beside it. */
.sized-bar.tight {
  --tool-width: var(--bar-tool);
}

.upright .tool {
  touch-action: pan-y;
}

.divider {
  block-size: var(--bar-control);
  inline-size: 1px;
  margin-inline: var(--bar-gap);
}

.upright .divider {
  block-size: 1px;
  inline-size: var(--bar-control);
  margin: var(--bar-gap) 0;
}

.paper {
  border-block-start: calc(var(--bar-icon) / 5) solid var(--zk-color-note-edge-shade);
  border-radius: var(--zk-rounded-note);
  block-size: var(--bar-icon);
  box-shadow: var(--shadow-on);
  /* Here the colour is the content. */
  forced-color-adjust: none;
  inline-size: var(--bar-icon);
}

.paper.wide {
  inline-size: calc(var(--bar-icon) * 1.6);
}

.kept {
  position: absolute;
  border-radius: var(--zk-rounded-full);
  background: currentcolor;
  block-size: 3px;
  inline-size: var(--bar-icon);
  inset-block-end: 3px;
}

@media (width < 520px) {
  .tool {
    block-size: max(var(--least), var(--bar-tool));
    min-inline-size: max(var(--least), var(--bar-tool));
  }

  .tool-name {
    position: absolute;
    overflow: hidden;
    clip-path: inset(50%);
    block-size: 1px;
    inline-size: 1px;
  }
}
</style>
