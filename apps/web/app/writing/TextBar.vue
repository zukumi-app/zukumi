<script setup lang="ts">
import type { Id, Rect } from '@zukumi/model';
import type { Size } from '~/selection/bar-place';
import { placeBar, widthForBar } from '~/selection/bar-placing';
import { useSteadyPlace } from '~/selection/steady-place';
import { useRovingFocus } from '~/look/roving-focus';
import type { TextCommand } from './text-commands';
import type { BarWish, TextFormat } from './text-field';
import TextTools from './TextTools.vue';

/** Stands at the marked text, or at the object while nothing is marked. */
const { object, format, bounds, canvas, obstacles, isOnPaper } = defineProps<{
  object: Id;
  format: TextFormat;
  bounds: Rect;
  canvas: Size;
  obstacles: readonly Rect[];
  isOnPaper: boolean;
}>();
const emit = defineEmits<{ run: [command: TextCommand]; back: [] }>();
const text = useText();
const bar = useTemplateRef<HTMLElement>('bar');
const tools = useTemplateRef<{ ask: (wish: BarWish) => void }>('tools');
const roving = useRovingFocus(bar);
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

/** A text gets wider with every character. The bar stays above where it began. */
const widthAtStart = shallowRef(bounds.width);
watch(
  () => object,
  () => {
    widthAtStart.value = bounds.width;
  },
);
const widest = computed(() => widthForBar(canvas, obstacles));
const place = useSteadyPlace(
  () => object,
  () => size.value,
  (before) => {
    const start = { ...bounds, width: Math.min(bounds.width, widthAtStart.value) };
    const situation = { before, isWriting: true };
    return placeBar(format.marked ?? start, size.value, { canvas, obstacles }, situation);
  },
);

const wished = shallowRef<BarWish | null>(null);
// Before the bar knows its size it is not visible, and nothing in it can take the focus.
watch(
  [wished, size],
  async ([wish, { width }]) => {
    if (wish === null || width === 0) return;
    wished.value = null;
    await nextTick();
    tools.value?.ask(wish);
  },
  { flush: 'post' },
);

defineExpose({
  ask: (wish: BarWish) => {
    wished.value = wish;
  },
});
</script>

<template>
  <!-- Pressing a button must not take the focus from the text. -->
  <div
    ref="bar"
    role="toolbar"
    :aria-label="text('formatting.tools')"
    class="bar floating absolute top-0 left-0 overflow-x-auto p-1.5"
    :class="{ invisible: size.width === 0 }"
    :style="{ transform: `translate(${place.x}px, ${place.y}px)`, maxWidth: `${widest}px` }"
    data-area="selection"
    @pointerdown.prevent
    @mousedown.prevent
    @keydown="roving.onKeydown"
    @focusin="roving.onFocusin"
  >
    <TextTools
      ref="tools"
      :look="format.look"
      :is-on-paper="isOnPaper"
      @run="emit('run', $event)"
      @back="emit('back')"
    />
  </div>
</template>

<style scoped>
/* On touch screens the tools stand above the keyboard, away from the menu of the system. */
@media (pointer: coarse) {
  .bar {
    display: none;
  }
}
</style>
