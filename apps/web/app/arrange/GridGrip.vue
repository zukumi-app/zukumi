<script setup lang="ts">
import type { Rect } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import { vTip } from '~/look/tip';
import type { Size } from '~/selection/bar-place';
import { DragOut } from '~/toolbar/drag-out';
import { placeGrip } from './grip-place';

/** Beside several selected objects: a click puts them in order, a pull chooses the columns. */
const { bounds, canvas, obstacles, columns } = defineProps<{
  bounds: Rect;
  canvas: Size;
  obstacles: readonly Rect[];
  /** Null while nobody is choosing. */
  columns: number | null;
}>();
const emit = defineEmits<{
  arrange: [];
  drag: [event: PointerEvent];
  step: [by: 1 | -1];
  cancel: [];
}>();
const text = useText();
const hint = useId();
const button = useTemplateRef<HTMLButtonElement>('button');
const size = shallowRef(0);
onMounted(() => {
  size.value = button.value?.offsetWidth ?? 0;
});
const place = computed(() => placeGrip(bounds, size.value, canvas, obstacles));

const dragOut = new DragOut<null>((_, event) => {
  emit('drag', event);
});
const listeners = dragOut.listenersFor(null);

/** The click after a pull must not arrange everything once more. One of a key comes without a pull. */
function onClick({ detail }: MouseEvent): void {
  if (detail === 0 || !dragOut.hasDragged) emit('arrange');
}

const steps: Readonly<Record<string, 1 | -1>> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
};

function onKeydown(event: KeyboardEvent): void {
  const step = steps[event.key];
  if (step !== undefined) emit('step', step);
  else if (event.key === 'Escape' && columns !== null) emit('cancel');
  else return;
  event.preventDefault();
  event.stopPropagation();
}
</script>

<template>
  <div class="absolute" :style="{ left: `${place.x}px`, top: `${place.y}px` }">
    <button
      ref="button"
      v-tip="{ text: text('arrange.grip') }"
      type="button"
      tabindex="0"
      class="grip grid cursor-ew-resize touch-none place-items-center rounded-full bg-canvas select-none hover:bg-hover"
      :aria-label="text('commands.grid')"
      :aria-describedby="hint"
      v-bind="listeners"
      @click="onClick"
      @keydown="onKeydown"
      @blur="emit('cancel')"
    >
      <AppIcon name="fourDots" />
    </button>
    <span :id="hint" class="sr-only">{{ text('arrange.gripKeys') }}</span>
    <span class="sr-only" aria-live="polite">
      {{ columns === null ? '' : text('arrange.columns', { count: columns }) }}
    </span>
  </div>
</template>

<style scoped>
.grip {
  block-size: 24px;
  inline-size: 24px;
  border: 2px solid var(--sr-color-selection);
  color: var(--sr-color-selection);
}

/* Dots need more weight than the lines of other signs. */
.grip :deep(path) {
  stroke-width: 3;
}

@media (pointer: coarse) {
  .grip {
    block-size: 44px;
    inline-size: 44px;
  }
}
</style>
