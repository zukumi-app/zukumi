<script setup lang="ts">
import type { Engine } from '@zukumi/engine';
import {
  withFirstColumnKept,
  type Direction,
  type DocumentView,
  type Id,
  type Operation,
  type Point,
  type Rect,
} from '@zukumi/model';
import { shownHeights } from '~/board/shown-heights';
import { addLine, linesOn, mostLines } from './edge-lines';
import CardButtons from './kanban/CardButtons.vue';
import { placeLineButtons, type LineButton } from './line-buttons';
import type { Lined } from './lined';
import type { NextField } from './next-field';
import PlusButton from './PlusButton.vue';
import { touchesProtected } from './protected';
import { usePlusSize } from './use-plus-size';

/** Adds rows and columns where they are missing: at the end and between two others. */
const { object, direction, view, mayProtect, engine, host, bounds, canvas, obstacles } =
  defineProps<{
    object: Lined;
    /** Of the language of the board. */
    direction: Direction;
    view: DocumentView;
    mayProtect: boolean;
    engine: Engine;
    host: HTMLElement;
    bounds: Rect;
    canvas: Rect;
    obstacles: readonly Rect[];
  }>();
const emit = defineEmits<{ add: [operations: readonly Operation[], object: Id, field: string] }>();
const text = useText();
const size = usePlusSize();
const pointer = shallowRef<Point | null>(null);
const grid = computed(() => linesOn(object, engine, direction));

function follow({ clientX, clientY, buttons, pointerType }: PointerEvent): void {
  if (buttons !== 0 && pointerType !== 'touch') return;
  const x = clientX - canvas.x;
  const y = clientY - canvas.y;
  const near = Math.min(Math.abs(x - bounds.x), Math.abs(y - bounds.y)) <= size.value / 2;
  pointer.value = near ? { x, y } : null;
}

/** The first tap reveals the button. Otherwise the canvas would open the neighbouring cell. */
function touch(event: PointerEvent): void {
  if (event.pointerType !== 'touch' || !event.isPrimary) return;
  if (event.target instanceof Element && event.target.closest('button') !== null) return;
  follow(event);
  if (isAtInserting(pointer.value)) event.stopPropagation();
}

/** Whether the button between two lines is there. */
function isAtInserting(at: Point | null): boolean {
  const button = places.value.find((item) => !item.append);
  if (at === null || button === undefined) return false;
  const [x, y] = [at.x - button.x, at.y - button.y];
  return x >= 0 && y >= 0 && x < size.value && y < size.value;
}

function leave(event: PointerEvent): void {
  if (event.pointerType !== 'touch') pointer.value = null;
}

const listening = new AbortController();
onMounted(() => {
  const { signal } = listening;
  globalThis.addEventListener('pointermove', follow, { signal });
  host.addEventListener('pointerdown', touch, { signal, capture: true });
  document.addEventListener('pointerleave', leave, { signal });
});
onBeforeUnmount(() => {
  listening.abort();
});

const places = computed(() => {
  if (grid.value === null) return [];
  // What else lies there changes with the board.
  toValue(() => view);
  const isFree = (at: Point, reach: number): boolean => engine.isFreeBeside(object.id, at, reach);
  const room = { size: size.value, canvas, obstacles, isFree };
  return placeLineButtons(bounds, grid.value, room, pointer.value);
});
const buttons = computed(() =>
  places.value.map((button) => ({
    ...button,
    label: label(button),
    reason: reasonAgainst(button),
  })),
);

const nextFor = (button: LineButton): NextField | null =>
  addLine(object, button, crypto.randomUUID(), {
    view,
    heightOf: shownHeights(engine, view),
  });

function reasonAgainst(button: LineButton): string | undefined {
  const next = nextFor(button);
  if (next === null) return limit(button);
  // Whatever lies behind the new line moves along.
  const isHeld = !mayProtect && touchesProtected(next.operations, view);
  return isHeld ? text('selection.anchored') : undefined;
}

function limit({ line }: LineButton): string {
  const count = mostLines(object, line);
  return object.kind === 'table'
    ? text(`table.${line}.limit`, { count })
    : text(`${object.kind}.limit`, { count });
}

function label({ line, append }: LineButton): string {
  const command = append ? 'add' : 'insert';
  if (object.kind === 'lanes') return text(`lanes.${command}`);
  const isOnTheLeft = line === 'columns' && !append && direction === 'rtl';
  return text(isOnTheLeft ? 'table.columns.insertBefore' : `table.${line}.${command}`);
}

/** The button between two lines stays while the pointer is on it. */
function hold({ append }: LineButton, event: PointerEvent): void {
  if (!append) event.stopPropagation();
}

function add(button: LineButton): void {
  const next = nextFor(button);
  if (next === null) return;
  const operations = withFirstColumnKept(next.operations, (id) => view.get(id), direction);
  emit('add', operations, object.id, next.field);
}
</script>

<template>
  <div
    v-for="button in buttons"
    :key="button.line + button.after"
    class="pointer-events-none absolute"
    :style="{ left: `${button.x}px`, top: `${button.y}px` }"
    @pointermove="hold(button, $event)"
  >
    <PlusButton :label="button.label" :size="size" :reason="button.reason" @add="add(button)" />
  </div>
  <CardButtons
    v-if="object.kind === 'kanban'"
    :kanban="object"
    :direction="direction"
    :view="view"
    :engine="engine"
    :bounds="bounds"
    :canvas="canvas"
    :obstacles="obstacles"
    :size="size"
    @add="(operations, card, field) => emit('add', operations, card, field)"
  />
</template>
