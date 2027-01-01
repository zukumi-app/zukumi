<script setup lang="ts" generic="Color extends string">
import { vTip } from '~/look/tip';
import { cssColor } from './free-color';
import SwatchButton from './SwatchButton.vue';

/** Small squares of paper. Each has a name, the chosen one also a tick. */
const props = withDefaults(
  defineProps<{
    colors: readonly Color[];
    label: string;
    /** Name of the colour token, `null` for no colour. */
    tokenOf: (color: Color) => string | null;
    /** One that is not among them has no tick anywhere. */
    chosen?: string | undefined;
    /** What new objects have, which a dot tells. */
    usual?: Color | null;
  }>(),
  { chosen: undefined, usual: null },
);
const emit = defineEmits<{ choose: [color: Color] }>();

const text = useText();
const textFor = useComposedText();

function nameOf(color: Color): string {
  const name = textFor(`color.${color}`);
  return color === props.usual ? text('ownChoice.usual', { value: name }) : name;
}

function fill(color: Color): string {
  const token = props.tokenOf(color);
  return cssColor(token ?? 'raised');
}
</script>

<template>
  <div role="group" :aria-label="label" class="flex shrink-0 items-center">
    <SwatchButton
      v-for="color in colors"
      :key="color"
      v-tip="{ text: nameOf(color), side: 'top' }"
      :class="{ 'no-color': tokenOf(color) === null }"
      :color="fill(color)"
      :is-chosen="color === chosen"
      :is-usual="color === usual"
      :aria-label="nameOf(color)"
      :aria-pressed="color === chosen"
      @click="emit('choose', color)"
    />
  </div>
</template>

<style scoped>
.no-color :deep(.paper) {
  background-image: linear-gradient(
    to top right,
    transparent 47%,
    var(--zk-color-danger) 47% 53%,
    transparent 53%
  );
}
</style>
