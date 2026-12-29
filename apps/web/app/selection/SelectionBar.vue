<script setup lang="ts">
import {
  applyStyle,
  inkColors,
  paperColors,
  type BoardObject,
  type ObjectOf,
  type Operation,
  type Point,
  type Rect,
  type ShapeVariant,
  type Style,
} from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import ColorSwatches from '~/look/ColorSwatches.vue';
import { useRovingFocus } from '~/look/roving-focus';
import ArrangeChoice from '~/arrange/ArrangeChoice.vue';
import type { BoardAction } from '~/commands/command';
import ConnectorChoice from '~/connectors/ConnectorChoice.vue';
import type { ToolChoice } from '~/toolbar/remember-choice';
import type { LineRoom, Size } from './bar-place';
import { placeBar, placeBarAtLine, widthForBar } from './bar-placing';
import type { ObjectAction } from './object-action';
import { clickOrigins, type Press } from './click-origin';
import { inkToken } from './colors';
import { holdOf, isFixed } from './fixed';
import FormatChoice from './FormatChoice.vue';
import { ofKind, sharedValue, type ChangeByKind } from './properties';
import { changeObjects, commonKind, noteScaleOf, sizeStepOf } from './changing-properties';
import { resumeWriting } from './resume-writing';
import { useSteadyPlace } from './steady-place';
import ShapeChoice from './ShapeChoice.vue';
import { styleOperations } from './shared-style';
import SizeChoice from './SizeChoice.vue';
import StyleControls from './StyleControls.vue';
import TextSizeChoice from './TextSizeChoice.vue';

const {
  objects,
  bounds,
  parts,
  reach,
  line,
  canvas,
  obstacles,
  clicked,
  pressed,
  canConnect,
  offered,
  isReadOnly,
  mayProtect,
  isAnchored,
  isPartChosen,
} = defineProps<{
  objects: readonly BoardObject[];
  bounds: Rect;
  /** The same for each of them, as far as the bar can avoid them. */
  parts: () => readonly Rect[];
  /** How far buttons or plates go beyond the usual room below the selection. */
  reach: number;
  /** If a single connector is selected. */
  line: LineRoom | null;
  canvas: Size;
  obstacles: readonly Rect[];
  /** Where the pointer was used last, on the canvas. */
  clicked: Point | null;
  /** The last press on the canvas, null once a key has been pressed. */
  pressed: Press | null;
  canConnect: boolean;
  /** Only what is possible without changing the objects. */
  isReadOnly: boolean;
  /** With full access protected objects can be changed like all others. */
  mayProtect: boolean;
  /** Something keeps its place, because it holds what the person may not change. */
  isAnchored: boolean;
  /** Only a part of the object is meant, so the bar leaves out what counts for all of it. */
  isPartChosen: boolean;
  offered: ReadonlySet<ObjectAction>;
}>();
const emit = defineEmits<{
  change: [operations: Operation[]];
  /** The next object of the kind shall look like this too. */
  remember: [choice: ToolChoice];
  connect: [event: MouseEvent];
  act: [action: BoardAction];
  /** The next character belongs to the selected object again. */
  resume: [];
  /** Everything else, in a menu at this place. */
  more: [at: Point];
}>();

defineSlots<{
  /** More about notes, if only notes are selected. */
  notes?: (props: { notes: ObjectOf<'note'>[]; side: 'top' | 'bottom' }) => unknown;
  /** Where a single object lies, whatever its kind. */
  place?: (props: { object: BoardObject; side: 'top' | 'bottom' }) => unknown;
  /** Controls only this kind of object has. */
  default: (props: { object: BoardObject; side: 'top' | 'bottom' }) => unknown;
}>();

const text = useText();
const { keysOf } = useKeyNames();
const bar = useTemplateRef<HTMLElement>('bar');
const fixedPart = useTemplateRef<HTMLElement>('fixedPart');
const roving = useRovingFocus(bar);
const clicks = clickOrigins(() => pressed);
const size = shallowRef<Size>({ width: 0, height: 0 });

const observer = new ResizeObserver(([entry]) => {
  const box = entry?.borderBoxSize[0];
  if (box !== undefined) size.value = { width: box.inlineSize, height: box.blockSize };
});
onMounted(() => {
  if (bar.value !== null) observer.observe(bar.value);
});
onBeforeUnmount(() => {
  observer.disconnect();
});

const widest = computed(() => widthForBar(canvas, obstacles));
const place = useSteadyPlace(
  () => objects.map(({ id }) => id).join(),
  () => size.value,
  (before) =>
    line === null
      ? placeBar(bounds, size.value, { canvas, obstacles, clicked }, { before, reach, parts })
      : { ...placeBarAtLine(line, size.value, { canvas, obstacles, clicked }), side: 'over' },
);
defineExpose({ rect: computed(() => ({ ...place.value, ...size.value })) });
const panelSide = computed(() => (place.value.y < (line?.middle.y ?? bounds.y) ? 'top' : 'bottom'));
const kind = computed(() => commonKind(free.value));
/** Nobody changes the look of these by mistake, or may not. */
const free = computed(() => objects.filter((object) => !isFixed(object, mayProtect)));
const isLocked = computed(() => free.value.length === 0);
const hold = computed(() => holdOf(objects));
const signKey = computed(() => {
  if (hold.value === 'veiled') return 'selection.veiled';
  return isAnchored ? 'selection.anchored' : 'selection.protected';
});
/** Joining comes first, a single group can only be taken apart. */
const grouping = computed(() =>
  (['group', 'ungroup'] as const).find((action) => offered.has(action)),
);
/** Where that takes the room, the lock is only in the object menu. */
const hasLock = computed(
  () =>
    (offered.has('lock') || offered.has('unlock')) &&
    !compact.value &&
    (grouping.value === undefined || canvas.width >= 480),
);
const notes = computed(() => ofKind(free.value, 'note'));
const texts = computed(() => ofKind(free.value, 'text'));
const shapes = computed(() => ofKind(free.value, 'shape'));
const connectors = computed(() => ofKind(free.value, 'connector'));
/** Lock and delete are also in the object menu. Leave room for 44 px touch targets. */
const compact = computed(() => kind.value === 'connector' && canvas.width < 480);

function change<K extends keyof ChangeByKind>(target: K, values: ChangeByKind[K]): void {
  emit('change', changeObjects(free.value, target, values));
}

function changeShape(variant: ShapeVariant): void {
  change('shape', { variant });
  emit('remember', { tool: 'shape', look: { variant } });
}

function changeConnector(look: ChangeByKind['connector']): void {
  change('connector', look);
  emit('remember', { tool: 'connector', look });
}

function changeStyle(style: Style): void {
  emit('change', styleOperations(free.value, style));
  const [first] = free.value;
  if (first === undefined || kind.value === null) return;
  // Tools keep a look under the names of the properties.
  const look = applyStyle(first, style);
  if (first.kind === 'shape' || first.kind === 'frame') {
    emit('remember', { tool: first.kind, look });
  }
}

provide(resumeWriting, () => {
  emit('resume');
});

/** Whoever clicks twice on the board wants to write there, and never uses what has just appeared. */
function guard(event: MouseEvent): void {
  const origin = clicks.originOf(event);
  if (origin === 'own') return;
  event.preventDefault();
  event.stopPropagation();
  if (event.type === 'click' && origin === 'second') emit('act', { type: 'open' });
}

/** Browsers scroll a control below the part that stays in place, unless they know its width. */
function onFocusin(event: FocusEvent): void {
  const width = fixedPart.value?.offsetWidth ?? 0;
  bar.value?.style.setProperty('scroll-padding-inline-end', `${String(width)}px`);
  roving.onFocusin(event);
}

/** Colours and sizes that stand in the bar itself. */
function onChosen({ detail, target }: MouseEvent): void {
  const isChoice = target instanceof Element && target.closest('[aria-pressed]') !== null;
  if (detail > 0 && isChoice) emit('resume');
}

function openMenu(): void {
  const { x, y } = place.value;
  emit('more', { x: x + size.value.width - 44, y: y + size.value.height });
}
</script>

<template>
  <div
    ref="bar"
    role="toolbar"
    :aria-label="text('selection.label')"
    class="floating absolute top-0 left-0 flex items-center overflow-x-auto p-1.5"
    :class="{ invisible: size.width === 0, 'gap-3': !compact }"
    :style="{ transform: `translate(${place.x}px, ${place.y}px)`, maxWidth: `${widest}px` }"
    data-area="selection"
    @pointerdown.capture="clicks.press"
    @mousedown.capture="guard"
    @click.capture="guard"
    @click="onChosen"
    @keydown="roving.onKeydown"
    @focusin="onFocusin"
  >
    <slot v-if="isReadOnly" name="notes" :notes="notes" :side="panelSide" />
    <div
      v-else-if="isLocked"
      class="flex items-center gap-2 px-2 text-small whitespace-nowrap max-sm:whitespace-normal"
    >
      <AppIcon :name="hold === 'protected' ? 'shield' : 'lock'" />
      {{ text(hold === 'protected' ? 'selection.onlyFull' : 'selection.locked') }}
      <!-- A reaction does not change the note itself. -->
      <slot v-if="commonKind(objects) === 'note'" name="notes" :notes="notes" :side="panelSide" />
    </div>
    <template v-else-if="kind === 'note'">
      <ColorSwatches
        :colors="paperColors"
        :label="text('note.color')"
        :token-of="(color) => `note-${color}`"
        :chosen="sharedValue(notes, 'color')"
        @choose="change('note', { color: $event })"
      />
      <FormatChoice
        :chosen="sharedValue(notes, 'format')"
        @choose="change('note', { format: $event })"
      />
      <SizeChoice
        :chosen="sizeStepOf(sharedValue(notes, 'scale'))"
        @choose="change('note', { scale: noteScaleOf($event) })"
      />
      <slot name="notes" :notes="notes" :side="panelSide" />
    </template>
    <template v-else-if="kind === 'text'">
      <TextSizeChoice
        :chosen="sharedValue(texts, 'fontSize')"
        @choose="change('text', { fontSize: $event })"
      />
      <ColorSwatches
        :colors="inkColors"
        :label="text('text.color')"
        :token-of="inkToken"
        :chosen="sharedValue(texts, 'color')"
        @choose="change('text', { color: $event })"
      />
    </template>
    <div v-else class="flex shrink-0 items-center gap-1">
      <p v-if="kind === null" class="px-2 text-small whitespace-nowrap">
        {{ text('selection.count', { count: objects.length }) }}
      </p>
      <ShapeChoice
        v-if="kind === 'shape'"
        :chosen="sharedValue(shapes, 'variant')"
        :side="panelSide"
        @choose="changeShape"
      />
      <ConnectorChoice
        v-if="kind === 'connector'"
        :connectors="connectors"
        :side="panelSide"
        :is-narrow="compact"
        @change="changeConnector"
        @change-captions="change('connector', $event)"
        @reverse="emit('act', { type: 'reverse' })"
        @add-text="emit('act', { type: 'add_caption' })"
      />
      <slot v-if="free.length === 1 && free[0]" :object="free[0]" :side="panelSide" />
      <StyleControls
        v-if="kind !== 'connector' && !isPartChosen"
        :objects="free"
        :side="panelSide"
        @change="changeStyle"
      />
    </div>
    <slot
      v-if="!isReadOnly && !isPartChosen && free.length === 1 && free[0]"
      name="place"
      :object="free[0]"
      :side="panelSide"
    />
    <!-- Stays in place when a narrow page has to scroll the rest. -->
    <div
      v-if="!isReadOnly && !isPartChosen"
      ref="fixedPart"
      class="sticky -end-1.5 -me-1.5 flex shrink-0 gap-1 bg-raised pe-1.5"
    >
      <BarButton
        v-if="grouping"
        :label="text(`commands.${grouping}`)"
        :keys="keysOf(grouping)"
        @click="emit('act', { type: grouping })"
      >
        <span class="flex items-center gap-1.5 text-small whitespace-nowrap">
          <AppIcon :name="grouping" />
          <span class="max-sm:hidden">{{ text(`commands.${grouping}`) }}</span>
        </span>
      </BarButton>
      <ArrangeChoice
        v-if="offered.has('align_left')"
        :offered="offered"
        :side="panelSide"
        @act="emit('act', $event)"
      />
      <BarButton
        v-if="canConnect"
        :label="text('connector.connect')"
        @click="emit('connect', $event)"
      >
        <AppIcon name="connect" />
      </BarButton>
      <span
        v-if="(hold === 'veiled' || hold === 'protected' || isAnchored) && !isLocked"
        class="flex items-center gap-1 text-small whitespace-nowrap"
        :class="{ 'px-1': !compact }"
      >
        <AppIcon :name="hold === 'veiled' ? 'hidden' : 'shield'" />
        <span :class="{ 'sr-only': compact }">{{ text(signKey) }}</span>
      </span>
      <BarButton
        v-if="hasLock"
        :label="text(isLocked ? 'selection.unlock' : 'selection.lock')"
        :keys="keysOf('lock')"
        @click="emit('act', { type: 'lock' })"
      >
        <AppIcon :name="isLocked ? 'unlock' : 'lock'" />
      </BarButton>
      <BarButton
        v-if="!compact && !isLocked"
        :label="text('selection.delete')"
        :keys="keysOf('delete')"
        @click="emit('act', { type: 'delete' })"
      >
        <AppIcon name="trash" />
      </BarButton>
      <BarButton :label="text('selection.more')" aria-haspopup="menu" @click="openMenu">
        <AppIcon name="more" />
      </BarButton>
    </div>
  </div>
</template>
