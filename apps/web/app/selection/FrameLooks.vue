<script setup lang="ts">
import {
  frameCorners,
  frameEdges,
  frameSides,
  type FrameEdge,
  type FrameSide,
  type Style,
} from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import { lineStyleIcons } from '~/look/line-styles';
import ChoiceRow from './ChoiceRow.vue';
import LevelOption from '~/settings/LevelOption.vue';
import { useOffered } from '~/settings/use-offered';
import { cornersAt, cornersFor, edgeAt, edgeFor } from './frame-looks';
import type { SharedStyle } from './shared-style';

/** Corners and edges of the selected frames, for all sides or for one of them. */
const { style } = defineProps<{ style: SharedStyle }>();
const emit = defineEmits<{ change: [style: Style] }>();

const text = useText();
const offered = useOffered();
const group = useId();
const side = shallowRef<FrameSide | 'all'>('all');

const cornerIcons = {
  square: 'cornerSquare',
  slight: 'cornerSlight',
  round: 'cornerRound',
  rounder: 'cornerRounder',
} as const;
const edgeIcons = {
  smooth: lineStyleIcons.solid,
  dashed: lineStyleIcons.dashed,
  dash_dotted: lineStyleIcons.dash_dotted,
  double: lineStyleIcons.double,
  wavy: 'lineWavy',
  zigzag: 'lineZigzag',
  torn: 'lineTorn',
  none: 'lineNone',
} as const;
const cornerItems = computed(() =>
  frameCorners.map((value) => ({ value, label: text(`shape.${value}`) })),
);
const playful: ReadonlySet<FrameEdge> = new Set([
  'dash_dotted',
  'double',
  'wavy',
  'zigzag',
  'torn',
]);
const inUse = computed(() => frameSides.map((each) => edgeAt(style, each)));
/** A plain edge is called like every plain line. */
function nameOf(edge: FrameEdge) {
  if (edge === 'none') return 'shape.noEdge';
  return `shape.${edge === 'smooth' ? 'solid' : edge}` as const;
}
const edgeItems = computed(() =>
  frameEdges
    .filter((edge) => !playful.has(edge) || offered('playfulEdges', inUse.value.includes(edge)))
    .map((value) => ({
      value,
      label: text(nameOf(value)),
    })),
);
</script>

<template>
  <LevelOption
    option="frameSides"
    :is-in-use="edgeAt(style, 'all') === undefined || cornersAt(style, 'all') === undefined"
  >
    <fieldset>
      <legend class="mb-1 text-tiny text-ink-soft">{{ text('shape.sides.label') }}</legend>
      <div class="flex items-center gap-3">
        <!-- The sides lie where they are on the board, in every language. -->
        <div class="sides grid gap-1" dir="ltr">
          <label
            v-for="each in ['all', ...frameSides] as const"
            :key="each"
            class="relative grid place-items-center rounded-sm bg-hover px-1 text-center text-tiny has-checked:bg-active has-checked:text-on-active"
            :style="{ gridArea: each }"
          >
            <input
              v-model="side"
              type="radio"
              :name="group"
              :value="each"
              :aria-label="text(`shape.sides.${each}`)"
              class="absolute inset-0 cursor-pointer appearance-none rounded-sm"
            />
            <span v-if="each === 'all'" aria-hidden="true">{{ text('shape.sides.all') }}</span>
          </label>
        </div>
        <p class="text-small" aria-hidden="true">{{ text(`shape.sides.${side}`) }}</p>
      </div>
    </fieldset>
  </LevelOption>
  <ChoiceRow
    v-slot="{ value }"
    is-named
    :label="text('shape.corners')"
    :items="cornerItems"
    :chosen="cornersAt(style, side)"
    @choose="emit('change', cornersFor($event, side))"
  >
    <AppIcon :name="cornerIcons[value]" />
  </ChoiceRow>
  <ChoiceRow
    v-slot="{ value }"
    is-named
    :label="text('shape.edge')"
    :items="edgeItems"
    :chosen="edgeAt(style, side)"
    @choose="emit('change', edgeFor($event, side))"
  >
    <AppIcon :name="edgeIcons[value]" />
  </ChoiceRow>
</template>

<style scoped>
.sides {
  --strip: 28px;

  grid-template-areas: '. top .' 'left all right' '. bottom .';
  grid-template-rows: var(--strip) 52px var(--strip);
  grid-template-columns: var(--strip) 88px var(--strip);
}

@media (pointer: coarse) {
  .sides {
    --strip: 44px;
  }
}
</style>
