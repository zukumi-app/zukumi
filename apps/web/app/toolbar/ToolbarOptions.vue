<script setup lang="ts">
import type { EngineState } from '@zukumi/engine';
import type { ConnectorProps, ShapeVariant, StickerName } from '@zukumi/model';
import type { CommandContext } from '~/commands/command';
import type { BuildingBlock } from '~/insert/building-blocks';
import { withInsertionTools, type InsertMenu } from '~/insert/use-inserting';
import { stickerContent } from '~/kinds/plain-content';
import type { EraserMode } from '~/kinds/stroke/eraser-mode';
import { useLaterParts } from '~/loading/use-later-parts';
import type { DragOut, DragOutListeners } from './drag-out';
import { shapeTemplate, type ToolDefaults } from './templates';
import { choosingListeners, isByKey, type ToolDrag } from './tool-drag';

/** What the chosen tool offers beside the bar. */
const { state, menu, isPickerOpen, defaults, eraser, recentShapes, inBar, context, dragOut } =
  defineProps<{
    state: EngineState;
    menu: InsertMenu | null;
    isPickerOpen: boolean;
    defaults: ToolDefaults;
    eraser: EraserMode;
    recentShapes: readonly ShapeVariant[];
    /** Tools the bar shows. */
    inBar: readonly string[];
    context: CommandContext;
    dragOut: DragOut<ToolDrag>;
  }>();
const emit = defineEmits<{
  chooseShape: [variant: ShapeVariant];
  placeShape: [variant: ShapeVariant];
  connector: [route: ConnectorProps['route'], event: MouseEvent];
  change: [defaults: ToolDefaults];
  pen: [pen: 'pen' | 'marker' | 'eraser'];
  erase: [mode: EraserMode];
  insert: [block: BuildingBlock, byKey: boolean];
  link: [url: string];
  sticker: [sticker: StickerName];
  adjust: [];
}>();
const { part, partWithField, loadAhead } = useLaterParts();
const withTexts = useAreaLoader();
const ToolOptions = part(() => import('./ToolOptions.vue'));
const ShapePicker = part(() => import('~/shapes/ShapePicker.vue'));
const PenOptions = part(() => import('~/kinds/stroke/PenOptions.vue'));
const LinkPanel = partWithField(() => import('~/insert/LinkPanel.vue'));
const InsertPanel = partWithField(() =>
  withInsertionTools(() => import('~/insert/InsertPanel.vue')),
);
const StickerPanel = partWithField(
  withTexts(['stickers'], () => import('~/kinds/sticker/StickerPanel.vue')),
);
onMounted(loadAhead);

const text = useText();
const shapePicker = useTemplateRef<{ focusChosen: () => void }>('shapePicker');
/** The shapes may appear a moment after somebody has asked for them. */
const awaitsShapes = shallowRef(false);
watch(
  [shapePicker, awaitsShapes],
  ([picker, isAwaited]) => {
    if (picker === null || !isAwaited) return;
    awaitsShapes.value = false;
    picker.focusChosen();
  },
  // The same key may just as well have closed them.
  { flush: 'post' },
);
watch(
  () => isPickerOpen,
  (isOpen) => {
    if (!isOpen) awaitsShapes.value = false;
  },
);
const isPen = computed(() => state.tool === 'stroke' || state.tool === 'eraser');

function penListenersFor(pen: 'pen' | 'marker' | 'eraser'): DragOutListeners {
  return choosingListeners(dragOut, () => {
    emit('pen', pen);
  });
}

function shapeListenersFor(variant: ShapeVariant): DragOutListeners {
  return dragOut.listenersFor(() => shapeTemplate({ ...defaults.shape, variant }));
}

function stickerListenersFor(sticker: StickerName): DragOutListeners {
  return dragOut.listenersFor(() => stickerContent(sticker).template, 'y');
}

function chooseSticker(sticker: StickerName): void {
  if (!dragOut.hasDragged) emit('sticker', sticker);
}

function chooseShape(variant: ShapeVariant, event: MouseEvent): void {
  if (dragOut.hasDragged) return;
  if (isByKey(event)) emit('placeShape', variant);
  else emit('chooseShape', variant);
}

defineExpose({
  /** For whoever opens them with the keyboard. */
  focusShapes: () => {
    awaitsShapes.value = true;
  },
});
</script>

<template>
  <InsertPanel
    v-if="menu === 'blocks'"
    :in-bar="inBar"
    :context="context"
    @insert="(block, byKey) => emit('insert', block, byKey)"
    @link="emit('link', $event)"
    @adjust="emit('adjust')"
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
    @connect="(route, event) => emit('connector', route, event)"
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
  <p v-else-if="state.tool === 'room'" role="status" class="floating max-w-96 px-4 py-2 text-small">
    {{ text('room.hint') }}
    <span class="pointer-coarse:hidden">{{ text('room.shift') }}</span>
  </p>
</template>
