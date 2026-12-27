<script setup lang="ts">
import type { EngineState, ObjectTemplate, Tool, ToolKind } from '@zukumi/engine';
import { isAvailable, type CommandContext } from '~/commands/command';
import type {
  ConnectorProps,
  Level,
  Preferences,
  ShapeVariant,
  StickerName,
  Template,
  ToolName,
} from '@zukumi/model';
import { buildingBlocks, type BuildingBlock } from '~/insert/building-blocks';
import { withInsertionTools, type InsertMenu } from '~/insert/use-inserting';
import { stickerContent } from '~/kinds/plain-content';
import type { ToolbarSide } from '~/layout/slots';
import { useLaterParts } from '~/loading/use-later-parts';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { useRovingFocus } from '~/look/roving-focus';
import { vTip } from '~/look/tip';
import { provideTooltipSide, type TooltipSide } from '~/look/tooltip-side';
import ShapeOutline from '~/shapes/ShapeOutline.vue';
import type ShapePickerType from '~/shapes/ShapePicker.vue';
import { DragOut, type DragOutListeners } from './drag-out';
import { nextLook, nextWords } from './next-look';
import type { EraserMode } from '~/kinds/stroke/PenOptions.vue';
import { hasToolNames, toolsFor, toolsOfPhase } from './chosen-tools';
import ToolbarHandle from './ToolbarHandle.vue';
import { shapeTemplate, templatesFrom, type ToolDefaults } from './templates';

const { part, partWithField, loadAhead } = useLaterParts();
const withTexts = useAreaLoader();
const loadShapePicker = () => import('~/shapes/ShapePicker.vue');
const ToolOptions = part(() => import('./ToolOptions.vue'));
const ShapePicker = part(loadShapePicker);
const PenOptions = part(() => import('~/kinds/stroke/PenOptions.vue'));
const LinkPanel = partWithField(() => import('~/insert/LinkPanel.vue'));
const InsertPanel = partWithField(() =>
  withInsertionTools(withTexts(['templates'], () => import('~/insert/InsertPanel.vue'))),
);
const StickerPanel = partWithField(
  withTexts(['stickers'], () => import('~/kinds/sticker/StickerPanel.vue')),
);
onMounted(loadAhead);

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
  defaults,
  recentShapes,
  menu,
  eraser,
  context,
  useTemplate,
  isOutlineOpen,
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
  /** What is offered of all that has no place in the bar. */
  menu: InsertMenu | null;
  defaults: ToolDefaults;
  eraser: EraserMode;
  recentShapes: readonly ShapeVariant[];
  /** Decides which tools are there. */
  context: CommandContext;
  useTemplate: (template: Template) => Promise<void>;
  isOutlineOpen: boolean;
}>();
const isPickerOpen = defineModel<boolean>('picker', { required: true });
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
  /** On a narrow page the header has no room for it. */
  outline: [];
  help: [];
  cancel: [];
  /** The handle is being dragged. */
  grab: [];
  dock: [side: ToolbarSide];
  tools: [tools: readonly string[]];
  /** The person wants more than the phase provides. */
  allTools: [];
}>();

const text = useText();
const { keysOf, announcedKeysOf } = useKeyNames();
const bar = useTemplateRef<HTMLElement>('bar');
// The handle comes first, but Tab leads to the tools.
const roving = useRovingFocus(bar, 1, '[aria-pressed="true"]');

const tools = computed(() =>
  (phaseTools === null ? toolsFor(level, chosenTools) : toolsOfPhase(phaseTools))
    .filter((command) => isAvailable(command, context))
    .map(({ name, action, icon }) => ({ command: name, name: action.tool, icon })),
);

const isUpright = computed(() => side === 'left' || side === 'right');
const hasNames = computed(() => hasToolNames(labels, level));
/** Everything opens towards the board. */
const opens = { bottom: 'top', left: 'right', right: 'left', top: 'bottom' } as const;
const openSide = computed<TooltipSide>(() => opens[side]);
provideTooltipSide(openSide);

const look = computed(() => nextLook(defaults));
const words = computed(() => nextWords(defaults, text));

const shapePicker = useTemplateRef<InstanceType<typeof ShapePickerType>>('shapePicker');
const dragOut = new DragOut<() => ObjectTemplate | null>((take, event) => {
  const template = take();
  if (template !== null) emit('drag', template, event);
});

/** Whether one click or one drag is enough for a new object. */
function creates(tool: Tool): tool is Exclude<ToolKind, 'stroke'> {
  return !['select', 'hand', 'comment', 'eraser', 'stroke', 'room', 'laser'].includes(tool);
}

const isPen = computed(() => state.tool === 'stroke' || state.tool === 'eraser');
const isInMore = computed(
  () =>
    tools.value.every(({ name }) => name !== state.tool) &&
    buildingBlocks.some(({ name }) => name === state.tool),
);

function listenersFor(tool: Tool): object {
  if (tool === 'stroke') {
    return choosingListeners(() => {
      emit('choose', tool, false);
    });
  }
  if (!creates(tool)) return {};
  return dragOut.listenersFor(() => templatesFrom(defaults)[tool]);
}

/** Nothing comes along with these, so a drag only chooses them. */
function choosingListeners(choose: () => void): DragOutListeners {
  return dragOut.listenersFor(() => {
    choose();
    return null;
  });
}

function penListenersFor(pen: 'pen' | 'marker' | 'eraser'): DragOutListeners {
  return choosingListeners(() => {
    emit('pen', pen);
  });
}

function shapeListenersFor(variant: ShapeVariant): DragOutListeners {
  return dragOut.listenersFor(() => shapeTemplate({ ...defaults.shape, variant }));
}

function stickerListenersFor(sticker: StickerName): DragOutListeners {
  return dragOut.listenersFor(() => stickerContent(sticker).template);
}

/** A click without a pointer comes from the keyboard. */
const isByKey = ({ detail }: MouseEvent) => detail === 0;

async function choose(tool: Tool, event: MouseEvent): Promise<void> {
  if (dragOut.hasDragged) return;
  if (tool === 'shape') {
    emit('choose', tool, event.detail > 1);
    if (!isByKey(event)) return;
    await loadShapePicker();
    // Once for the part itself and once for what it shows.
    await nextTick();
    await nextTick();
    shapePicker.value?.focusChosen();
  } else if (isByKey(event) && creates(tool)) emit('place', tool);
  else if (isByKey(event) && tool === 'comment') emit('comment');
  else if (isByKey(event) && tool === 'room') emit('room');
  else emit('choose', tool, event.detail > 1);
}

function chooseSticker(sticker: StickerName): void {
  if (!dragOut.hasDragged) emit('sticker', sticker);
}

function chooseShape(variant: ShapeVariant, event: MouseEvent): void {
  if (dragOut.hasDragged) return;
  if (isByKey(event)) emit('placeShape', variant);
  else emit('chooseShape', variant);
}

function chooseConnector(route: ConnectorProps['route'], event: MouseEvent): void {
  emit('change', { ...defaults, connector: { ...defaults.connector, route } });
  void choose('connector', event);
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
    @keydown.esc="emit('cancel')"
  >
    <!-- Next to an upright toolbar it lies above the board and moves nothing. -->
    <div
      class="flex empty:hidden"
      :class="{
        'max-w-full': !isUpright,
        'absolute start-full z-10 ms-3 w-max max-w-[70vw]': side === 'left',
        'absolute end-full z-10 me-3 w-max max-w-[70vw]': side === 'right',
      }"
    >
      <InsertPanel
        v-if="menu === 'blocks'"
        :use-template="useTemplate"
        :can-point="context.canPoint"
        @insert="emit('insert', $event)"
        @link="emit('link', $event)"
      />
      <LinkPanel v-else-if="menu === 'link'" @link="emit('link', $event)" />
      <StickerPanel
        v-else-if="menu === 'stickers'"
        :listeners-for="stickerListenersFor"
        @choose="chooseSticker"
      />
      <ShapePicker
        v-else-if="isPickerOpen"
        ref="shapePicker"
        class="floating p-3"
        :label="text('shape.choose')"
        :chosen="defaults.shape.variant"
        :recent="recentShapes"
        has-connectors
        :listeners-for="shapeListenersFor"
        @choose="chooseShape"
        @connect="chooseConnector"
      />
      <PenOptions
        v-else-if="isPen"
        :stroke="defaults.stroke"
        :eraser="state.tool === 'eraser' ? eraser : null"
        :listeners-for="penListenersFor"
        @choose="emit('pen', $event)"
        @change="emit('change', { ...defaults, stroke: $event })"
        @erase="emit('erase', $event)"
      />
      <ToolOptions
        v-else-if="state.tool === 'note' || state.tool === 'text' || state.tool === 'connector'"
        :tool="state.tool"
        :defaults="defaults"
        @change="emit('change', $event)"
      />
      <p
        v-else-if="state.tool === 'room'"
        role="status"
        class="floating max-w-96 px-4 py-2 text-small"
      >
        {{ text('room.hint') }}
      </p>
    </div>
    <div
      ref="bar"
      role="toolbar"
      :aria-label="text('tools.label')"
      :aria-orientation="isUpright ? 'vertical' : 'horizontal'"
      class="bar floating flex max-w-full items-center"
      :class="[
        size,
        isUpright ? 'upright flex-col overflow-y-auto' : 'overflow-x-auto',
        { nameless: !hasNames },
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
        type="button"
        class="tool flex shrink-0 flex-col items-center justify-center rounded-md text-tiny hover:bg-hover aria-expanded:bg-active aria-expanded:text-on-active aria-[current=true]:bg-active aria-[current=true]:text-on-active"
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
      <BarButton
        :label="text('outline.title')"
        :aria-expanded="isOutlineOpen"
        class="md:hidden"
        @click="emit('outline')"
      >
        <AppIcon name="list" />
      </BarButton>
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

<style scoped>
/* Every size keeps the same proportions. */
.bar {
  --least: 24px;
  --bar-padding: var(--sr-component-toolbar-padding);
  --bar-gap: var(--sr-component-toolbar-gap);
  --bar-icon: var(--sr-component-toolbar-icon);
  --bar-tool: var(--sr-component-toolbar-tool);
  --bar-control: var(--sr-component-toolbar-control);
  --bar-handle: var(--sr-component-toolbar-handle);
  --tool-height: var(--sr-component-tool-button-height);
  --tool-width: var(--sr-component-tool-button-width);

  padding: var(--bar-padding);
  gap: var(--bar-gap);
}

.bar.small {
  --bar-padding: var(--sr-component-toolbar-small-padding);
  --bar-gap: var(--sr-component-toolbar-small-gap);
  --bar-icon: var(--sr-component-toolbar-small-icon);
  --bar-tool: var(--sr-component-toolbar-small-tool);
  --bar-control: var(--sr-component-toolbar-small-control);
  --bar-handle: var(--sr-component-toolbar-small-handle);
  --tool-height: var(--sr-component-tool-button-small-height);
  --tool-width: var(--sr-component-tool-button-small-width);
}

.bar.large {
  --bar-padding: var(--sr-component-toolbar-large-padding);
  --bar-gap: var(--sr-component-toolbar-large-gap);
  --bar-icon: var(--sr-component-toolbar-large-icon);
  --bar-tool: var(--sr-component-toolbar-large-tool);
  --bar-control: var(--sr-component-toolbar-large-control);
  --bar-handle: var(--sr-component-toolbar-large-handle);
  --tool-height: var(--sr-component-tool-button-large-height);
  --tool-width: var(--sr-component-tool-button-large-width);
}

/* A shade at an edge says that there is more. The covers scroll along and hide it at the ends. */
.bar {
  background:
    linear-gradient(to right, var(--sr-color-raised) 40%, transparent) left / 40px 100% local,
    linear-gradient(to left, var(--sr-color-raised) 40%, transparent) right / 40px 100% local,
    linear-gradient(to right, var(--sr-color-shadow-far), transparent) left / 16px 100%,
    linear-gradient(to left, var(--sr-color-shadow-far), transparent) right / 16px 100%,
    var(--sr-color-raised);
  background-repeat: no-repeat;
}

.bar.upright {
  background:
    linear-gradient(var(--sr-color-raised) 40%, transparent) top / 100% 40px local,
    linear-gradient(transparent, var(--sr-color-raised) 60%) bottom / 100% 40px local,
    linear-gradient(var(--sr-color-shadow-far), transparent) top / 100% 16px,
    linear-gradient(transparent, var(--sr-color-shadow-far)) bottom / 100% 16px,
    var(--sr-color-raised);
  background-repeat: no-repeat;
  max-block-size: calc(100dvh - var(--sr-component-header-height) - 24px);
}

.bar.nameless {
  --tool-height: var(--bar-tool);
  --tool-width: var(--bar-tool);
}

.bar :deep(svg) {
  block-size: var(--bar-icon);
  inline-size: var(--bar-icon);
}

/* The line stays as strong as in every other icon. */
.bar :deep(path) {
  vector-effect: non-scaling-stroke;
}

.nameless .tool-name {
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
  /* A drag that begins here belongs to the tool, not to the scrolling of the page. */
  touch-action: none;
  user-select: none;
}

.large .tool-name {
  font-size: var(--sr-typography-small-font-size);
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
  border-block-start: calc(var(--bar-icon) / 5) solid var(--sr-color-note-edge-shade);
  border-radius: var(--sr-rounded-note);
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
  border-radius: var(--sr-rounded-full);
  background: currentcolor;
  block-size: 3px;
  inline-size: var(--bar-icon);
  inset-block-end: 3px;
}

@media (pointer: coarse) {
  .bar {
    --least: 44px;
  }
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
