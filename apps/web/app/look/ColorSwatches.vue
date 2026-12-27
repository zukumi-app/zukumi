<script setup lang="ts" generic="Color extends string">
import AppIcon from './AppIcon.vue';
import { vTip } from './tip';

/** Small squares of paper. Each has a name, the chosen one also a tick. */
const {
  colors,
  label,
  tokenOf,
  chosen = undefined,
} = defineProps<{
  colors: readonly Color[];
  label: string;
  /** Name of the colour token, `null` for no colour. */
  tokenOf: (color: Color) => string | null;
  chosen?: Color | undefined;
}>();
const emit = defineEmits<{ choose: [color: Color] }>();
const text = useText();

const nameOf = (color: Color) => text(`color.${color}` as Parameters<typeof text>[0]);

function fill(color: Color): string {
  const token = tokenOf(color);
  return token === null ? 'var(--sr-color-raised)' : `var(--sr-color-${token})`;
}
</script>

<template>
  <div role="group" :aria-label="label" class="flex shrink-0 items-center gap-1">
    <button
      v-for="color in colors"
      :key="color"
      v-tip="{ text: nameOf(color) }"
      type="button"
      class="swatch relative grid place-items-center rounded-note"
      :class="{ 'no-color': tokenOf(color) === null }"
      :style="{ backgroundColor: fill(color) }"
      :aria-label="nameOf(color)"
      :aria-pressed="color === chosen"
      @click="emit('choose', color)"
    >
      <AppIcon v-if="color === chosen" name="check" class="tick" />
    </button>
  </div>
</template>

<style scoped>
.swatch {
  block-size: 28px;
  border: 1px solid var(--sr-color-edge);
  /* Here the colour is the content. */
  forced-color-adjust: none;
  inline-size: 28px;
}

@media (pointer: coarse) {
  .swatch {
    block-size: 44px;
    inline-size: 44px;
  }
}

/* Readable on every colour, light or dark. */
.tick {
  border-radius: var(--sr-rounded-full);
  background: var(--sr-color-raised);
  color: var(--sr-color-ink);
  scale: 0.8;
}

.no-color {
  background-image: linear-gradient(
    to top right,
    transparent 47%,
    var(--sr-color-danger) 47% 53%,
    transparent 53%
  );
}

@media (pointer: coarse) {
  .swatch::after {
    position: absolute;
    content: '';
    inset: -8px;
  }
}
</style>
