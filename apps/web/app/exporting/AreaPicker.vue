<script setup lang="ts">
import { wholePixels } from '@zukumi/engine/export';
import type { Point, Rect } from '@zukumi/model';
import type { BoardView } from '@zukumi/model/service';
import { announce } from '~/announce/announcer';
import { rectOnCanvas, visibleRect, type CanvasSize } from '~/rounds/visible-rect';
import { between, middleOf, moved, withSides, type Side } from './area';
import type { ExportPurpose } from './choices';

/** A box around the part of the board that is wanted, by pointer, by taps or by keyboard. */
const { purpose, view, canvas } = defineProps<{
  purpose: ExportPurpose;
  view: BoardView;
  canvas: CanvasSize;
}>();
const emit = defineEmits<{ confirm: [area: Rect]; cancel: []; show: [area: Rect] }>();

/** CSS pixels. Less than this is a tap or a trembling hand. */
const LEAST = 8;
const STEP = 10;

const text = useText();
const { locale } = useI18n();
const formats = useFormats();
const surface = useTemplateRef<HTMLElement>('surface');
const area = shallowRef<Rect | null>(null);
/** The opposite corner follows the pointer until it is let go, or until the second tap. */
const fixedCorner = shallowRef<Point | null>(null);
/** What the pointer holds: sides of the box, or the whole box by this place. */
const held = shallowRef<readonly Side[] | Point | null>(null);

const grips = [
  ['left'],
  ['top'],
  ['right'],
  ['bottom'],
  ['left', 'top'],
  ['right', 'top'],
  ['right', 'bottom'],
  ['left', 'bottom'],
] as const satisfies readonly (readonly Side[])[];

const least = computed(() => LEAST / view.zoom);
const box = computed(() => {
  if (area.value === null) return null;
  const { x, y, width, height } = rectOnCanvas(area.value, view, canvas);
  return {
    left: `${String(x)}px`,
    top: `${String(y)}px`,
    width: `${String(width)}px`,
    height: `${String(height)}px`,
  };
});
const size = computed(() => {
  const whole = new Intl.NumberFormat(formats.value);
  return area.value === null
    ? ''
    : text('exporting.area.size', {
        width: whole.format(wholePixels(area.value.width)),
        height: whole.format(wholePixels(area.value.height)),
      });
});

function placeOf({ clientX, clientY }: PointerEvent): Point {
  const { left = 0, top = 0 } = surface.value?.getBoundingClientRect() ?? {};
  const shown = visibleRect(view, canvas);
  return { x: shown.x + (clientX - left) / view.zoom, y: shown.y + (clientY - top) / view.zoom };
}

function isPrimary({ isPrimary: isFirst, button }: PointerEvent): boolean {
  return isFirst && button === 0;
}

function begin(event: PointerEvent): void {
  if (!isPrimary(event)) return;
  surface.value?.setPointerCapture(event.pointerId);
  const place = placeOf(event);
  if (fixedCorner.value === null) {
    fixedCorner.value = place;
    area.value = null;
  } else {
    area.value = between(fixedCorner.value, place);
  }
}

function hold(event: PointerEvent, what: readonly Side[] | 'box'): void {
  if (!isPrimary(event)) return;
  surface.value?.setPointerCapture(event.pointerId);
  held.value = what === 'box' ? placeOf(event) : what;
}

function follow(event: PointerEvent): void {
  if (!event.isPrimary) return;
  const place = placeOf(event);
  if (fixedCorner.value !== null) {
    area.value = between(fixedCorner.value, place);
  } else if (held.value !== null && area.value !== null) {
    if ('x' in held.value) {
      area.value = moved(area.value, {
        x: place.x - held.value.x,
        y: place.y - held.value.y,
      });
      held.value = place;
    } else {
      area.value = withSides(area.value, held.value, place, least.value);
    }
  }
}

function letGo(event: PointerEvent): void {
  if (!event.isPrimary) return;
  held.value = null;
  const { width = 0, height = 0 } = area.value ?? {};
  if (width >= least.value && height >= least.value) fixedCorner.value = null;
}

function interrupt(): void {
  held.value = null;
  fixedCorner.value = null;
}

const arrows: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/** Moves the box, or with Shift its lower right corner. */
function push(way: Point, isSizing: boolean): Rect {
  if (area.value === null) return middleOf(visibleRect(view, canvas));
  const by = { x: (way.x * STEP) / view.zoom, y: (way.y * STEP) / view.zoom };
  if (!isSizing) return moved(area.value, by);
  const { x, y, width, height } = area.value;
  const corner = { x: x + width + by.x, y: y + height + by.y };
  return withSides(area.value, ['right', 'bottom'], corner, least.value);
}

function change(next: Rect): void {
  interrupt();
  area.value = next;
  emit('show', next);
  announce(size.value);
}

function confirm(): void {
  if (area.value !== null) emit('confirm', area.value);
}

function onKeydown(event: KeyboardEvent): void {
  const arrow = arrows[event.key];
  if (event.key === 'Escape') {
    emit('cancel');
  } else if (event.ctrlKey || event.metaKey || event.altKey) {
    return;
  } else if (arrow !== undefined) {
    change(push(arrow, event.shiftKey));
  } else if (event.key === 'Enter' && event.target === surface.value) {
    if (area.value === null) change(middleOf(visibleRect(view, canvas)));
    else confirm();
  } else {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

/** The board goes on below, but nothing on it takes the focus meanwhile. */
let covered: readonly Element[] = [];
onMounted(() => {
  surface.value?.focus();
  const siblings = [...(surface.value?.parentElement?.children ?? [])];
  covered = siblings.filter((each) => each !== surface.value && !each.hasAttribute('inert'));
  for (const each of covered) each.toggleAttribute('inert', true);
});
onBeforeUnmount(() => {
  for (const each of covered) each.removeAttribute('inert');
});
</script>

<template>
  <div
    ref="surface"
    role="dialog"
    tabindex="-1"
    :lang="locale"
    :aria-label="text('exporting.parts.area')"
    aria-describedby="area-hint"
    class="surface absolute inset-0 z-20 overflow-clip outline-none"
    @pointerdown.self="begin"
    @pointermove="follow"
    @pointerup="letGo"
    @pointercancel="interrupt"
    @contextmenu.prevent
    @keydown="onKeydown"
  >
    <div
      v-if="box"
      aria-hidden="true"
      class="box absolute"
      :class="{ 'pointer-events-none': fixedCorner }"
      :style="box"
      @pointerdown.self="hold($event, 'box')"
    >
      <span
        v-for="sides in grips"
        :key="sides.join()"
        class="grip absolute"
        :class="sides"
        @pointerdown="hold($event, sides)"
      />
    </div>
    <div class="pointer-events-none absolute inset-x-3 bottom-4 flex justify-center">
      <div
        class="floating pointer-events-auto flex max-w-full flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3"
      >
        <p id="area-hint" class="max-w-96 text-small">
          {{ text('exporting.area.hint') }}
          <span class="pointer-coarse:sr-only">{{ text('exporting.area.keys') }}</span>
        </p>
        <div class="flex items-center gap-2">
          <span class="text-small text-ink-soft tabular-nums empty:hidden">{{ size }}</span>
          <UButton
            color="neutral"
            variant="ghost"
            :label="text('exporting.area.back')"
            @click="emit('cancel')"
          />
          <UButton
            :label="text(purpose === 'print' ? 'exporting.print.start' : 'exporting.area.confirm')"
            :aria-disabled="area === null"
            @click="confirm"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.surface {
  cursor: crosshair;
  touch-action: none;
}

.box {
  /* Covers what does not go into the file. */
  box-shadow: 0 0 0 100vmax var(--zk-color-scrim);
  container-type: size;
  cursor: move;
  outline: 2px solid var(--zk-color-selection);
}

.grip {
  --size: 24px;

  block-size: var(--size);
  inline-size: var(--size);
  margin: calc(var(--size) / -2);
  inset: 50% auto auto 50%;
}

.grip::after {
  position: absolute;
  border: 2px solid var(--zk-color-selection);
  border-radius: var(--zk-rounded-note);
  background: var(--zk-color-raised);
  content: '';
  inset: calc(var(--size) / 2 - 6px);
}

.left {
  cursor: ew-resize;
  left: 0;
}

.right {
  cursor: ew-resize;
  left: 100%;
}

.top {
  cursor: ns-resize;
  top: 0;
}

.bottom {
  cursor: ns-resize;
  top: 100%;
}

.left.top,
.right.bottom {
  cursor: nwse-resize;
}

.right.top,
.left.bottom {
  cursor: nesw-resize;
}

/* The handles in the middle go when they would cover those at the corners. */
@container (width < 48px) {
  .top:not(.left, .right),
  .bottom:not(.left, .right) {
    display: none;
  }
}

@container (height < 48px) {
  .left:not(.top, .bottom),
  .right:not(.top, .bottom) {
    display: none;
  }
}

@media (pointer: coarse) {
  .grip {
    --size: 44px;
  }

  @container (width < 88px) {
    .top:not(.left, .right),
    .bottom:not(.left, .right) {
      display: none;
    }
  }

  @container (height < 88px) {
    .left:not(.top, .bottom),
    .right:not(.top, .bottom) {
      display: none;
    }
  }
}
</style>
