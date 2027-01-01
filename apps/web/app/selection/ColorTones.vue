<script setup lang="ts" generic="Color extends NamedColor">
import type { FreeColor } from '@zukumi/model';
import { vTip } from '~/look/tip';
import { toneOf, type Tone } from './color-tones';
import type { NamedColor } from './colors';
import SwatchButton from './SwatchButton.vue';

/** Below each named colour a lighter and a darker tone of it. */
const { colors, tokenOf } = defineProps<{
  colors: readonly Color[];
  tokenOf: (color: Color) => string | null;
  chosen: string | undefined;
}>();
const emit = defineEmits<{ choose: [color: FreeColor] }>();
const text = useText();
const textFor = useComposedText();

const rows = computed(() =>
  (['lighter', 'darker'] as const satisfies readonly Tone[]).map((tone) => ({
    tone,
    tones: colors.map((name) => ({
      name,
      color: toneOf(tokenOf(name), tone),
      label: text(`ownChoice.${tone}`, { color: textFor(`color.${name}`) }),
    })),
  })),
);
</script>

<template>
  <div role="group" :aria-label="text('ownChoice.moreTones')">
    <div v-for="{ tone, tones } in rows" :key="tone" class="flex pointer-coarse:flex-wrap">
      <template v-for="{ name, color, label: called } in tones" :key="name">
        <SwatchButton
          v-if="color !== null"
          v-tip="{ text: called, side: 'top' }"
          :color="color"
          :is-chosen="color === chosen"
          :aria-label="called"
          :aria-pressed="color === chosen"
          @click="emit('choose', color)"
        />
        <!-- Keeps the others below the colour they come from. -->
        <span v-else class="w-6 shrink-0 pointer-coarse:hidden" />
      </template>
    </div>
  </div>
</template>
