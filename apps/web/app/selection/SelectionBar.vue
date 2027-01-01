<script setup lang="ts">
import {
  inkColors,
  isReadText,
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
import { useLaterParts } from '~/loading/use-later-parts';
import { useRovingFocus } from '~/look/roving-focus';
import ArrangeChoice from '~/arrange/ArrangeChoice.vue';
import type { BoardAction } from '~/commands/command';
import ConnectorChoice from '~/connectors/ConnectorChoice.vue';
import { isLabelled, type Labelled } from '~/notes/labels';
import type { ToolChoice } from '~/toolbar/remember-choice';
import type { LineRoom, Size } from './bar-place';
import { placeBar, placeBarAtLine, widthForBar } from './bar-placing';
import type { ObjectAction } from './object-action';
import { clickOrigins, type Press } from './click-origin';
import ColorChoice from './ColorChoice.vue';
import { inkToken } from './colors';
import { holdOf, isFixed, isTextFixed } from './fixed';
import FormatChoice from './FormatChoice.vue';
import { ofKind, sharedValue, type CaptionChange, type ChangeByKind } from './properties';
import { changeObjects, commonKind, noteScaleOf, sizeStepOf } from './changing-properties';
import { resumeWriting } from './resume-writing';
import { useSteadyPlace } from './steady-place';
import ShapeChoice from './ShapeChoice.vue';
import { choiceFrom, sharedStyle, steppedSizes, styleOperations } from './shared-style';
import SizeChoice from './SizeChoice.vue';
import StyleControls from './StyleControls.vue';
import TextForm from './TextForm.vue';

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
  /** A look that counts for all words, also for those with one of their own. */
  dress: [objects: readonly BoardObject[], style: Style];
  /** For all texts on lines that follow them. */
  captions: [lines: readonly BoardObject[], change: CaptionChange];
  /** The same, but nobody has decided yet. Without any that is over. */
  try: [operations: Operation[]];
  /** The next object of the kind shall look like this too. */
  remember: [choice: ToolChoice];
  connect: [event: MouseEvent];
  act: [action: BoardAction];
  assign: [event: MouseEvent, side: 'top' | 'bottom'];
  /** The next character belongs to the selected object again. */
  resume: [];
  /** The click has chosen something that stands in the bar itself. */
  chosen: [event: MouseEvent];
  /** Everything else, in a menu at this place. */
  more: [at: Point];
}>();

defineSlots<{
  /** More about notes, if only notes are selected. */
  notes?: (props: { notes: ObjectOf<'note'>[]; side: 'top' | 'bottom' }) => unknown;
  /** What notes and cards are labelled with, if nothing else is selected. */
  labels?: (props: { objects: readonly Labelled[]; side: 'top' | 'bottom' }) => unknown;
  /** The size of all words, if no property holds it. */
  size?: (props: { objects: readonly BoardObject[]; side: 'top' | 'bottom' }) => unknown;
  /** The look of all words. */
  style?: (props: { objects: readonly BoardObject[]; side: 'top' | 'bottom' }) => unknown;
  /** Where a single object lies, whatever its kind. */
  place?: (props: { object: BoardObject; side: 'top' | 'bottom' }) => unknown;
  /** Controls only this kind of object has. */
  default: (props: { object: BoardObject; side: 'top' | 'bottom' }) => unknown;
}>();

const text = useText();
const { rarePart } = useLaterParts();
/** Few boards have programs. */
const LanguageChoice = rarePart(() => import('./LanguageChoice.vue'));
const { keysOf } = useKeyNames();
const bar = useTemplateRef<HTMLElement>('bar');
const fixedPart = useTemplateRef<HTMLElement>('fixedPart');
const roving = useRovingFocus(bar);
const clicks = clickOrigins(() => pressed);
/**
 * As long as it is lower than any button its parts have not loaded, and nobody sees the bar. It still
 * takes the focus, which may be on its way to a part that has just come.
 */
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
/** Of a locked object only what can be written in it still changes. */
const fillable = computed(() => {
  const [only, second] = isLocked.value ? objects : [];
  return only === undefined || second !== undefined || isTextFixed(only, mayProtect) ? null : only;
});
const hold = computed(() => holdOf(objects));
/** Whoever may lift it reads no reason why not, as the button for it stands beside. */
const holdKey = computed(() => {
  if (hold.value !== 'protected') return 'selection.locked';
  return mayProtect ? 'selection.protected' : 'selection.onlyFull';
});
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
const labelled = computed(() =>
  free.value.every(isLabelled) ? free.value.filter(isLabelled) : [],
);
const pads = computed(() => ofKind(free.value, 'pad'));
const texts = computed(() => ofKind(free.value, 'text'));
const shapes = computed(() => ofKind(free.value, 'shape'));
const connectors = computed(() => ofKind(free.value, 'connector'));
/** Lock and delete are also in the object menu. Leave room for 44 px touch targets. */
const compact = computed(() => kind.value === 'connector' && canvas.width < 480);

function change<K extends keyof ChangeByKind>(target: K, values: ChangeByKind[K]): void {
  emit('change', changeObjects(free.value, target, values));
}

function tryOut(operations: Operation[] | null): void {
  emit('try', operations ?? []);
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
  const isForWords = style.ink !== undefined || style.fontSize !== undefined;
  if (isForWords) emit('dress', free.value, style);
  else emit('change', styleOperations(free.value, style));
  const [first] = free.value;
  const choice = first === undefined || kind.value === null ? null : choiceFrom(first, style);
  if (choice !== null) emit('remember', choice);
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
function onChosen(event: MouseEvent): void {
  const { target } = event;
  if (target instanceof Element && target.closest('[aria-pressed]') !== null) emit('chosen', event);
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
    :class="{ 'pointer-events-none opacity-0': size.height < 24, 'gap-3 max-sm:gap-1': !compact }"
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
      {{ text(holdKey) }}
      <!-- A reaction does not change the note itself. -->
      <slot v-if="commonKind(objects) === 'note'" name="notes" :notes="notes" :side="panelSide" />
      <slot v-if="fillable" :object="fillable" :side="panelSide" />
    </div>
    <!-- In every bar: what only this kind has, its colour, its size, the look of its text. -->
    <template v-else-if="kind === 'note'">
      <FormatChoice
        :chosen="sharedValue(notes, 'format')"
        @choose="change('note', { format: $event })"
      />
      <ColorChoice
        :side="panelSide"
        :colors="paperColors"
        :label="text('note.color')"
        :token-of="(color) => `note-${color}`"
        :chosen="sharedValue(notes, 'color')"
        usual="straw"
        @choose="change('note', { color: $event })"
        @try="tryOut($event && changeObjects(free, 'note', { color: $event }))"
      />
      <SizeChoice
        :chosen="sizeStepOf(sharedValue(notes, 'scale'))"
        @choose="change('note', { scale: noteScaleOf($event) })"
      />
      <slot name="size" :objects="free" :side="panelSide" />
      <slot name="style" :objects="free" :side="panelSide" />
      <slot name="labels" :objects="labelled" :side="panelSide" />
      <slot name="notes" :notes="notes" :side="panelSide" />
    </template>
    <template v-else-if="kind === 'text'">
      <TextForm
        :texts="texts"
        :side="panelSide"
        @change="change('text', $event)"
        @resize="changeStyle({ fontSize: $event })"
        @turn="emit('act', { type: 'open' })"
        @step="emit('change', steppedSizes(free, $event))"
      >
        <LanguageChoice
          v-if="sharedValue(texts, 'readAs') === 'code'"
          :texts="texts"
          :side="panelSide"
          @choose="change('text', { language: $event })"
        />
      </TextForm>
      <ColorChoice
        v-if="!texts.some(isReadText)"
        mark="text"
        :side="panelSide"
        :colors="inkColors"
        :label="text('text.color')"
        :token-of="inkToken"
        :chosen="sharedStyle(texts).ink"
        usual="ink"
        @choose="changeStyle({ ink: $event })"
        @try="tryOut($event && changeObjects(free, 'text', { color: $event }))"
      />
      <slot name="style" :objects="free" :side="panelSide" />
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
        v-if="kind === 'connector' && !isPartChosen"
        :connectors="connectors"
        :side="panelSide"
        :is-narrow="compact"
        @change="changeConnector"
        @change-captions="emit('captions', connectors, $event)"
        @reverse="emit('act', { type: 'reverse' })"
        @add-text="emit('act', { type: 'add_caption' })"
      />
      <slot v-if="free.length === 1 && free[0]" :object="free[0]" :side="panelSide" />
      <StyleControls
        v-if="kind !== 'connector' && !isPartChosen"
        :objects="free"
        :side="panelSide"
        @change="changeStyle"
        @step="emit('change', steppedSizes(free, $event))"
        @try="tryOut($event && styleOperations(free, $event))"
      />
      <SizeChoice
        v-if="kind === 'pad'"
        :chosen="sizeStepOf(sharedValue(pads, 'scale'))"
        @choose="change('pad', { scale: noteScaleOf($event) })"
      />
      <slot v-if="!isPartChosen" name="size" :objects="free" :side="panelSide" />
      <slot v-if="!isPartChosen" name="style" :objects="free" :side="panelSide" />
      <slot v-if="labelled.length > 0" name="labels" :objects="labelled" :side="panelSide" />
    </div>
    <slot
      v-if="!isReadOnly && !isPartChosen && free.length === 1 && free[0]"
      name="place"
      :object="free[0]"
      :side="panelSide"
    />
    <BarButton
      v-if="!isReadOnly && !isPartChosen && offered.has('assign')"
      :label="text('commands.assign')"
      aria-haspopup="dialog"
      @click="emit('assign', $event, panelSide)"
    >
      <AppIcon name="people" />
    </BarButton>
    <!-- Stays in place when a narrow page has to scroll the rest. -->
    <div
      v-if="!isReadOnly && (!isPartChosen || isLocked)"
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
        <span class="flex items-center gap-1.5 text-small whitespace-nowrap">
          <AppIcon :name="isLocked ? 'unlock' : 'lock'" />
          <span v-if="isLocked">{{ text('selection.unlock') }}</span>
        </span>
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
