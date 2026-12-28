<script setup lang="ts">
import type { EngineState } from '@zukumi/engine';
import type { ConnectorProps, ShapeVariant, StickerName } from '@zukumi/model';
import type { Template } from '@zukumi/model/service';
import type { BuildingBlock } from '~/insert/building-blocks';
import { withInsertionTools, type InsertMenu } from '~/insert/use-inserting';
import { stickerContent } from '~/kinds/plain-content';
import type { EraserMode } from '~/kinds/stroke/eraser-mode';
import { useLaterParts } from '~/loading/use-later-parts';
import type { DragOut, DragOutListeners } from './drag-out';
import { shapeTemplate, type ToolDefaults } from './templates';
import { choosingListeners, isByKey, type ToolDrag } from './tool-drag';

/** What the chosen tool offers beside the bar. */
const {
  state,
  menu,
  isPickerOpen,
  defaults,
  eraser,
  recentShapes,
  canPoint,
  useTemplate,
  dragOut,
} = defineProps<{
  state: EngineState;
  menu: InsertMenu | null;
  isPickerOpen: boolean;
  defaults: ToolDefaults;
  eraser: EraserMode;
  recentShapes: readonly ShapeVariant[];
  canPoint: boolean;
  useTemplate: (template: Template) => Promise<void>;
  dragOut: DragOut<ToolDrag>;
}>();
const emit = defineEmits<{
  chooseShape: [variant: ShapeVariant];
  placeShape: [variant: ShapeVariant];
  connector: [route: ConnectorProps['route'], event: MouseEvent];
  change: [defaults: ToolDefaults];
  pen: [pen: 'pen' | 'marker' | 'eraser'];
  erase: [mode: EraserMode];
  insert: [block: BuildingBlock];
  link: [url: string];
  sticker: [sticker: StickerName];
}>();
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

const text = useText();
const shapePicker = useTemplateRef<{ focusChosen: () => void }>('shapePicker');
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
  return dragOut.listenersFor(() => stickerContent(sticker).template);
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
  loadShapes: loadShapePicker,
  focusChosen: () => shapePicker.value?.focusChosen(),
});
</script>

<template>
  <InsertPanel
    v-if="menu === 'blocks'"
    :use-template="useTemplate"
    :can-point="canPoint"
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
  </p>
</template>
