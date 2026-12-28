<script setup lang="ts" generic="Color extends string">
import AppIcon from './AppIcon.vue';
import { vTip } from './tip';

/** Small squares of paper. Each has a name, the chosen one also a tick. */
const props = withDefaults(
  defineProps<{
    colors: readonly Color[];
    label: string;
    /** Name of the colour token, `null` for no colour. */
    tokenOf: (color: Color) => string | null;
    chosen?: Color | undefined;
  }>(),
  { chosen: undefined },
);
const emit = defineEmits<{ choose: [color: Color] }>();

const textFor = useComposedText();
const nameOf = (color: Color): string => textFor(`color.${color}`);

function fill(color: Color): string {
  const token = props.tokenOf(color);
  return token === null ? 'var(--zk-color-raised)' : `var(--zk-color-${token})`;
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
  border: 1px solid var(--zk-color-edge);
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
  border-radius: var(--zk-rounded-full);
  background: var(--zk-color-raised);
  color: var(--zk-color-ink);
  scale: 0.8;
}

.no-color {
  background-image: linear-gradient(
    to top right,
    transparent 47%,
    var(--zk-color-danger) 47% 53%,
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
