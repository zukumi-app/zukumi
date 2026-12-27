<script setup lang="ts">
import type { ShapeVariant } from '@zukumi/model';
import { useRovingFocus } from '~/look/roving-focus';
import type { DragOutListeners } from '~/toolbar/drag-out';
import { shapeCommand } from './shape-command';
import ShapeOutline from './ShapeOutline.vue';

/** Shapes in rows of five. Tells which one the person looks at, so that its name can be shown. */
const {
  shapes,
  label,
  chosen = undefined,
  listenersFor = undefined,
} = defineProps<{
  shapes: readonly ShapeVariant[];
  label: string;
  chosen?: ShapeVariant | undefined;
  /** For shapes that can be dragged onto the board. */
  listenersFor?: ((variant: ShapeVariant) => DragOutListeners) | undefined;
}>();
const emit = defineEmits<{
  choose: [variant: ShapeVariant, event: MouseEvent];
  look: [variant: ShapeVariant | null];
}>();

const columns = 5;

const text = useText();
const { announcedKeysOf } = useKeyNames();
const grid = useTemplateRef<HTMLElement>('grid');
const roving = useRovingFocus(grid, columns);

function announced(variant: ShapeVariant): string | undefined {
  const command = shapeCommand(variant);
  return command === undefined ? undefined : announcedKeysOf(command);
}
</script>

<template>
  <div
    ref="grid"
    role="group"
    :aria-label="label"
    class="grid w-max gap-1"
    :style="{ gridTemplateColumns: `repeat(${columns}, auto)` }"
    @keydown="roving.onKeydown"
    @focusin="roving.onFocusin"
    @focusout="emit('look', null)"
    @pointerleave="emit('look', null)"
  >
    <button
      v-for="variant in shapes"
      :key="variant"
      type="button"
      class="grid size-11 place-items-center rounded-sm hover:bg-hover aria-pressed:bg-active aria-pressed:text-on-active"
      :class="{ 'touch-none select-none': listenersFor }"
      :aria-label="text(`variant.${variant}`)"
      :aria-pressed="variant === chosen"
      :aria-keyshortcuts="announced(variant)"
      v-bind="listenersFor?.(variant)"
      @click="emit('choose', variant, $event)"
      @focus="emit('look', variant)"
      @pointerenter="emit('look', variant)"
    >
      <ShapeOutline :variant="variant" is-large />
    </button>
  </div>
</template>
