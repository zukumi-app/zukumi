<script setup lang="ts">
import { inkColors, markerColors, markerWidths, type BoardObject, type Style } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import { lineStyleIcons } from '~/look/line-styles';
import LevelOption from '~/settings/LevelOption.vue';
import { useOffered } from '~/settings/use-offered';
import BarPopover from './BarPopover.vue';
import ChoiceRow from './ChoiceRow.vue';
import ColorChoice from './ColorChoice.vue';
import ColorMark from './ColorMark.vue';
import FrameLooks from './FrameLooks.vue';
import { lineStylesFor } from './line-style-choice';
import { fillToken, inkToken, markerToken, paperInkToken, strokeToken } from './colors';
import {
  fillsFor,
  hasFillAndBorder,
  isStyled,
  sharedStyle,
  strokesFor,
  strokeWidthsFor,
  usualColors,
} from './shared-style';
import TextSizeChoice from './TextSizeChoice.vue';
import { useColorName } from './use-color-name';

/** Colours, lines and text of the selected objects, as far as all of them have these. */
const { objects, side } = defineProps<{
  objects: readonly BoardObject[];
  /** Where panels have room without covering the objects. */
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{
  change: [style: Style];
  /** Several text sizes, each of which goes to its next one. */
  step: [by: 1 | -1];
  /** Not decided yet, `null` once that is over. */
  try: [style: Style | null];
}>();

const text = useText();
const formats = useFormats();
const nameOf = useColorName();
const style = computed(() => sharedStyle(objects));
const usual = computed(() => usualColors(objects));
/** Other objects begin anew with what is in use. */
const chosenIds = computed(() => objects.map(({ id }) => id).join());
const has = (part: keyof Style) => Object.hasOwn(style.value, part);
const colorNames = computed(() => {
  const color = text('note.color');
  return hasFillAndBorder(objects)
    ? { fill: text('shape.fill'), stroke: text('shape.stroke') }
    : { fill: color, stroke: color };
});
/** Several fills count as paper, because its tones are readable everywhere. */
const textToken = computed(() => (style.value.fill === 'none' ? inkToken : paperInkToken));

const cornerIcons = {
  square: 'cornerSquare',
  slight: 'cornerSlight',
  round: 'cornerRound',
  rounder: 'cornerRounder',
} as const;
const alignIcons = { start: 'alignStart', center: 'alignCenter', end: 'alignEnd' } as const;
const verticalIcons = { top: 'alignTop', middle: 'alignMiddle', bottom: 'alignBottom' } as const;

type NamedLook =
  | keyof typeof lineStyleIcons
  | keyof typeof cornerIcons
  | keyof typeof alignIcons
  | keyof typeof verticalIcons;
/** What a closed panel has chosen, for readers. */
const spoken = (look: NamedLook | undefined): string =>
  text(look === undefined ? 'connector.mixed' : `shape.${look}`);
const named = <Name extends NamedLook>(...names: Name[]) =>
  names.map((value) => ({ value, label: text(`shape.${value}`) }));
const alignment = computed(() =>
  [style.value.align, style.value.verticalAlign].map(spoken).join(', '),
);
const offered = useOffered();
const styleItems = computed(() => named(...lineStylesFor(style.value.strokeStyle, offered)));
const alignItems = computed(() => named('start', 'center', 'end'));
const verticalItems = computed(() => named('top', 'middle', 'bottom'));
const inPixels = (widths: readonly number[]) =>
  widths.map((value) => ({ value, label: `${String(value)} px` }));
const opacityItems = computed(() => {
  const percent = new Intl.NumberFormat(formats.value, { style: 'percent' });
  return [1, 0.75, 0.5, 0.25].map((value) => ({ value, label: percent.format(value) }));
});
</script>

<template>
  <LevelOption
    v-if="has('corners')"
    :key="`look ${chosenIds}`"
    option="frameLook"
    :is-in-use="
      isStyled(objects, 'corners', 'cornersAt', 'edgeTop', 'edgeRight', 'edgeBottom', 'edgeLeft')
    "
  >
    <BarPopover
      :side="side"
      :label="text('shape.cornersAndEdge')"
      :description="spoken(style.corners)"
    >
      <template #button>
        <AppIcon :name="cornerIcons[style.corners ?? 'slight']" />
      </template>
      <FrameLooks :style="style" @change="emit('change', $event)" />
    </BarPopover>
  </LevelOption>
  <ColorChoice
    v-if="has('fill') && !has('opacity')"
    :side="side"
    :colors="fillsFor(objects)"
    :label="colorNames.fill"
    :token-of="fillToken"
    :chosen="style.fill"
    :usual="usual.fill"
    @choose="emit('change', { fill: $event })"
    @try="emit('try', $event && { fill: $event })"
  />
  <BarPopover
    v-else-if="has('fill')"
    :side="side"
    :label="colorNames.fill"
    :description="nameOf(style.fill)"
  >
    <template #button><ColorMark :token="style.fill && fillToken(style.fill)" /></template>
    <ColorChoice
      is-panel
      :colors="fillsFor(objects)"
      :label="colorNames.fill"
      :token-of="fillToken"
      :chosen="style.fill"
      :usual="usual.fill"
      @choose="emit('change', { fill: $event })"
      @try="emit('try', $event && { fill: $event })"
    />
    <LevelOption option="opacity" :is-in-use="isStyled(objects, 'opacity')">
      <ChoiceRow
        :label="text('shape.opacity')"
        :items="opacityItems"
        :chosen="style.opacity"
        @choose="emit('change', { opacity: $event })"
      />
    </LevelOption>
  </BarPopover>
  <ColorChoice
    v-if="has('stroke') && !has('strokeWidth')"
    mark="line"
    :side="side"
    :colors="strokesFor(objects)"
    :label="colorNames.stroke"
    :token-of="strokeToken"
    :chosen="style.stroke"
    :usual="usual.stroke"
    @choose="emit('change', { stroke: $event })"
    @try="emit('try', $event && { stroke: $event })"
  />
  <BarPopover
    v-else-if="has('stroke')"
    :side="side"
    :label="colorNames.stroke"
    :description="nameOf(style.stroke)"
  >
    <template #button>
      <ColorMark shape="line" :token="style.stroke && strokeToken(style.stroke)" />
    </template>
    <ColorChoice
      is-panel
      :colors="strokesFor(objects)"
      :label="colorNames.stroke"
      :token-of="strokeToken"
      :chosen="style.stroke"
      :usual="usual.stroke"
      @choose="emit('change', { stroke: $event })"
      @try="emit('try', $event && { stroke: $event })"
    />
    <LevelOption option="lineWidth" :is-in-use="isStyled(objects, 'strokeWidth')">
      <ChoiceRow
        :label="text('shape.strokeWidth')"
        :items="inPixels(strokeWidthsFor(objects))"
        :chosen="style.strokeWidth"
        @choose="emit('change', { strokeWidth: $event })"
      />
    </LevelOption>
    <LevelOption
      v-if="has('strokeStyle')"
      option="lineStyle"
      :is-in-use="isStyled(objects, 'strokeStyle')"
    >
      <ChoiceRow
        v-slot="{ value }"
        :label="text('shape.strokeStyle')"
        :items="styleItems"
        :chosen="style.strokeStyle"
        @choose="emit('change', { strokeStyle: $event })"
      >
        <AppIcon :name="lineStyleIcons[value]" />
      </ChoiceRow>
    </LevelOption>
  </BarPopover>
  <BarPopover
    v-if="has('marker')"
    :side="side"
    :label="text('note.color')"
    :description="nameOf(style.marker)"
  >
    <template #button>
      <ColorMark shape="line" :token="style.marker && markerToken(style.marker)" />
    </template>
    <ColorChoice
      is-panel
      :colors="markerColors"
      :label="text('note.color')"
      :token-of="markerToken"
      :chosen="style.marker"
      @choose="emit('change', { marker: $event })"
      @try="emit('try', $event && { marker: $event })"
    />
    <LevelOption option="lineWidth" :is-in-use="isStyled(objects, 'markerWidth')">
      <ChoiceRow
        :label="text('shape.strokeWidth')"
        :items="inPixels(markerWidths)"
        :chosen="style.markerWidth"
        @choose="emit('change', { markerWidth: $event })"
      />
    </LevelOption>
  </BarPopover>
  <TextSizeChoice
    v-if="has('fontSize')"
    :side="side"
    :chosen="style.fontSize"
    @choose="emit('change', { fontSize: $event })"
    @step="emit('step', $event)"
  />
  <ColorChoice
    v-if="has('ink')"
    mark="text"
    :side="side"
    :colors="inkColors"
    :label="text('text.color')"
    :token-of="textToken"
    :chosen="style.ink"
    usual="ink"
    @choose="emit('change', { ink: $event })"
    @try="emit('try', $event && { ink: $event })"
  />
  <LevelOption
    v-if="has('align')"
    :key="`alignment ${chosenIds}`"
    option="textAlignment"
    :is-in-use="isStyled(objects, 'align', 'verticalAlign')"
  >
    <BarPopover :side="side" :label="text('shape.align')" :description="alignment">
      <template #button><AppIcon :name="alignIcons[style.align ?? 'center']" /></template>
      <ChoiceRow
        v-slot="{ value }"
        :label="text('shape.horizontal')"
        :items="alignItems"
        :chosen="style.align"
        @choose="emit('change', { align: $event })"
      >
        <AppIcon :name="alignIcons[value]" />
      </ChoiceRow>
      <ChoiceRow
        v-slot="{ value }"
        :label="text('shape.vertical')"
        :items="verticalItems"
        :chosen="style.verticalAlign"
        @choose="emit('change', { verticalAlign: $event })"
      >
        <AppIcon :name="verticalIcons[value]" />
      </ChoiceRow>
    </BarPopover>
  </LevelOption>
</template>
