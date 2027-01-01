<script setup lang="ts" generic="Color extends NamedColor">
import type { FreeColor } from '@zukumi/model';
import { useLaterParts } from '~/loading/use-later-parts';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import { ownHabits } from '~/session/habits';
import type { NamedColor } from './colors';
import ColorSwatches from './ColorSwatches.vue';
import ResetButton from './ResetButton.vue';
import { useFreeChoice } from './use-free-choice';

/** The named colours in one row, more tones of them on demand, then one's own and the way back. */
const { chosen, token, usual } = defineProps<{
  colors: readonly Color[];
  label: string;
  tokenOf: (color: Color | FreeColor) => string | null;
  chosen: Color | FreeColor | undefined;
  /** What stands for the chosen colour, `null` for none, `undefined` for several. */
  token: string | null | undefined;
  usual: Color | null;
}>();
const emit = defineEmits<{
  choose: [color: Color | FreeColor];
  done: [];
  try: [color: FreeColor | null];
}>();
const text = useText();
const isFree = useFreeChoice();
const { rarePart } = useLaterParts();
const FreeColorFields = rarePart(() => import('./FreeColorFields.vue'));
const ColorTones = rarePart(() => import('./ColorTones.vue'));
const isMixing = shallowRef(false);

const tonesHabit = 'color-tones';
const hasTones = shallowRef(ownHabits.getItem(tonesHabit) === 'open');

function turnTones(): void {
  hasTones.value = !hasTones.value;
  ownHabits.setItem(tonesHabit, hasTones.value ? 'open' : 'closed');
}

/** Its codes are free colours, which not every level has. */
const areTonesShown = computed(() => isFree.value && hasTones.value && !isMixing.value);

function decide(color: Color | FreeColor): void {
  emit('choose', color);
  emit('done');
}
</script>

<template>
  <div
    class="flex w-max flex-col gap-1.5 pointer-coarse:max-w-44"
    :class="{ 'max-h-50 overflow-y-auto': areTonesShown }"
  >
    <ColorSwatches
      v-if="!isMixing"
      :colors="colors"
      :label="label"
      :token-of="tokenOf"
      :chosen="chosen"
      :usual="usual"
      class="pointer-coarse:flex-wrap"
      @choose="decide"
    />
    <ColorTones
      v-if="areTonesShown"
      :colors="colors"
      :token-of="tokenOf"
      :chosen="chosen"
      @choose="decide"
    />
    <!-- Own colours fill the width of the named ones, and wrap. The picker has a width of its own. -->
    <div
      v-if="isFree || usual !== null"
      class="flex items-center"
      :class="{ 'w-0 min-w-full': !isMixing }"
    >
      <FreeColorFields
        v-if="isFree"
        v-model:mixing="isMixing"
        class="min-w-0 flex-1"
        :chosen="chosen"
        :token="token"
        @choose="emit('choose', $event)"
        @try="emit('try', $event)"
      />
      <BarButton
        v-if="isFree && !isMixing"
        class="ms-auto"
        :label="text('ownChoice.moreTones')"
        :aria-expanded="hasTones"
        @click="turnTones"
      >
        <AppIcon name="chevronRight" :class="hasTones ? '-rotate-90' : 'rotate-90'" />
      </BarButton>
      <ResetButton
        v-if="!isMixing && usual !== null"
        :class="{ 'ms-auto': !isFree }"
        :effect="text('ownChoice.resetColor')"
        :is-usual="chosen === usual"
        @reset="decide(usual)"
      />
    </div>
  </div>
</template>
