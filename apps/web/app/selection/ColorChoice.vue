<script setup lang="ts" generic="Color extends NamedColor">
import type { FreeColor } from '@zukumi/model';
import BarPopover from './BarPopover.vue';
import ColorMark from './ColorMark.vue';
import ColorPanel from './ColorPanel.vue';
import type { NamedColor } from './colors';
import { useColorName } from './use-color-name';

/**
 * The one way to choose a colour, behind one button in every bar. At first it offers the named ones,
 * from the advanced level on any other as well.
 */
const {
  colors,
  label,
  chosen,
  tokenOf,
  usual = null,
  isPanel,
  side = 'top',
  mark = 'area',
} = defineProps<{
  colors: readonly Color[];
  label: string;
  /** Name of the colour token, `null` for no colour. */
  tokenOf: (color: Color | FreeColor) => string | null;
  /** `undefined` for several. */
  chosen: Color | FreeColor | undefined;
  /** What new objects have, as a way back. */
  usual?: Color | null | undefined;
  /** Stands in a panel that is open already. */
  isPanel?: boolean;
  /** Where the panel of a bar has room. */
  side?: 'top' | 'bottom';
  /** What the button shows in the colour. */
  mark?: 'area' | 'line' | 'text';
}>();
const emit = defineEmits<{
  choose: [color: Color | FreeColor];
  /** A named colour is a decision, while one of one's own may still need another try. */
  done: [];
  /** Not decided yet, `null` once that is over. */
  try: [color: FreeColor | null];
}>();

const nameOf = useColorName();

const token = computed(() => (chosen === undefined ? undefined : tokenOf(chosen)));
const panel = computed(() => ({ colors, label, tokenOf, chosen, usual, token: token.value }));
</script>

<template>
  <BarPopover v-if="!isPanel" :side="side" :label="label" :description="nameOf(chosen)">
    <template #button><ColorMark :shape="mark" :token="token" /></template>
    <template #default="{ close }">
      <ColorPanel
        v-bind="panel"
        @choose="emit('choose', $event)"
        @try="emit('try', $event)"
        @done="close"
      />
    </template>
  </BarPopover>
  <ColorPanel
    v-else
    v-bind="panel"
    @choose="emit('choose', $event)"
    @try="emit('try', $event)"
    @done="emit('done')"
  />
</template>
