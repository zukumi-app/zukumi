<script setup lang="ts">
import { usualFontSize } from '@zukumi/model';
import { useLaterParts } from '~/loading/use-later-parts';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import BarPopover from './BarPopover.vue';
import { resumeWriting } from './resume-writing';
import { mostTextSize, nextListedSize, readableSize, type LargestListed } from './text-sizes';
import { useFreeChoice } from './use-free-choice';

/**
 * The one way to choose a text size in every bar: one size up or down beside the number, which opens all
 * of them. From the advanced level on it takes any other size as well.
 */
const {
  chosen,
  real = null,
  usual = usualFontSize,
  isPanel,
  side = 'top',
  most = mostTextSize,
  largest = 96,
} = defineProps<{
  /** `null` for a text that follows something else, `undefined` for several sizes. */
  chosen: number | null | undefined;
  /** How large the text is while it follows, if anybody knows. */
  real?: number | null | undefined;
  /** The way back, `null` to follow again. */
  usual?: number | null;
  /** Stands in a panel that is open already. */
  isPanel?: boolean;
  /** Where the panel of a bar has room. */
  side?: 'top' | 'bottom';
  /** The largest that has any effect. */
  most?: number;
  /** Where the list ends. */
  largest?: LargestListed;
}>();
const emit = defineEmits<{
  choose: [fontSize: number];
  follow: [];
  /** Several sizes, each of which goes to its next one. */
  step: [by: 1 | -1];
}>();
const text = useText();
const { rarePart } = useLaterParts();
const TextSizePanel = rarePart(() => import('./TextSizePanel.vue'));

/** Older objects can have fractions, which tell nobody anything. */
const shown = computed(() => {
  const size = chosen ?? (chosen === null ? real : undefined);
  return readableSize(size ?? undefined);
});
const isFree = useFreeChoice();
const resume = inject(resumeWriting, () => undefined);
const steps = [
  { by: -1, icon: 'minus', name: 'smaller' },
  { by: 1, icon: 'add', name: 'larger' },
] as const;

/** `undefined` for several, which nobody can sum up. */
const nextOf = (by: 1 | -1): number | null | undefined =>
  shown.value === undefined ? undefined : nextListedSize(shown.value, by, largest);

function step(by: 1 | -1, { detail }: MouseEvent): void {
  const next = nextOf(by);
  if (next === undefined) emit('step', by);
  else if (next !== null) emit('choose', next);
  // Whoever has used the pointer goes on writing. With the keyboard the focus stays for the next step.
  if (detail > 0) resume();
}

const panel = computed(() => ({ chosen, usual, most, largest, shown: shown.value }));
</script>

<template>
  <TextSizePanel
    v-if="isPanel"
    v-bind="panel"
    has-steps
    @choose="emit('choose', $event)"
    @follow="emit('follow')"
  />
  <div v-else class="flex shrink-0 items-center">
    <template v-for="{ by, icon, name } in steps" :key="by">
      <BarPopover
        v-if="by === 1"
        :side="side"
        :label="text('text.sizeNow', { size: shown ?? '–' })"
        :starts-in-field="isFree"
      >
        <template #button>
          <span class="min-w-6 text-center text-label tabular-nums" aria-hidden="true">{{
            shown ?? '–'
          }}</span>
        </template>
        <template #default="{ close }">
          <TextSizePanel
            v-bind="panel"
            @choose="emit('choose', $event)"
            @follow="emit('follow')"
            @done="close"
          />
        </template>
      </BarPopover>
      <BarButton
        class="min-w-6! px-0! max-sm:hidden pointer-coarse:hidden"
        :label="text(`ownChoice.${name}`)"
        :disabled="nextOf(by) === null"
        @click="step(by, $event)"
      >
        <AppIcon :name="icon" />
      </BarButton>
    </template>
  </div>
</template>
