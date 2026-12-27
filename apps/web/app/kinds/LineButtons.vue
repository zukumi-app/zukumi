<script setup lang="ts">
import type { Engine } from '@zukumi/engine';
import type { DocumentView, Id, Operation, Point, Rect } from '@zukumi/model';
import { addLine, linesOn, mostLines } from './edge-lines';
import CardButtons from './kanban/CardButtons.vue';
import { placeLineButtons, type LineButton } from './line-buttons';
import type { Lined } from './lined';
import PlusButton from './PlusButton.vue';
import { touchesProtected } from './protected';
import { usePlusSize } from './use-plus-size';

/** Adds rows and columns where they are missing: at the end and between two others. */
const { object, view, mayProtect, engine, host, bounds, canvas, obstacles } = defineProps<{
  object: Lined;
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
const grid = computed(() => linesOn(object, engine));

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
  if (event.target instanceof Element && event.target.closest('button')) return;
  follow(event);
  const at = pointer.value;
  const button = places.value.find((item) => !item.append);
  if (!at || !button) return;
  const x = at.x - button.x;
  const y = at.y - button.y;
  if (x >= 0 && y >= 0 && x < size.value && y < size.value) event.stopPropagation();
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
onBeforeUnmount(() => listening.abort());

const places = computed(() => {
  if (grid.value === null) return [];
  return placeLineButtons(bounds, grid.value, size.value, canvas, obstacles, pointer.value);
});
const buttons = computed(() =>
  places.value.map((button) => ({
    ...button,
    label: label(button),
    reason: reasonAgainst(button),
  })),
);

const nextFor = ({ line, after }: LineButton) =>
  addLine(object, line, after, crypto.randomUUID(), view);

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
  return object.kind === 'lanes' ? text(`lanes.${command}`) : text(`table.${line}.${command}`);
}

function add(button: LineButton): void {
  const next = nextFor(button);
  if (next !== null) emit('add', next.operations, object.id, next.field);
}
</script>

<template>
  <div
    v-for="button in buttons"
    :key="button.line + button.after"
    class="absolute"
    :style="{ left: `${button.x}px`, top: `${button.y}px` }"
    @pointermove="!button.append && $event.stopPropagation()"
  >
    <PlusButton :label="button.label" :size="size" :reason="button.reason" @add="add(button)" />
  </div>
  <CardButtons
    v-if="object.kind === 'kanban'"
    :kanban="object"
    :view="view"
    :engine="engine"
    :bounds="bounds"
    :canvas="canvas"
    :obstacles="obstacles"
    :size="size"
    @add="(operations, card, field) => emit('add', operations, card, field)"
  />
</template>
