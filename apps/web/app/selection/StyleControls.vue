<script setup lang="ts">
import { inkColors, shapeStrokeWidths, type BoardObject, type Style } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import ColorSwatches from '~/look/ColorSwatches.vue';
import BarPopover from './BarPopover.vue';
import ChoiceRow from './ChoiceRow.vue';
import ColorMark from './ColorMark.vue';
import { fillToken, inkToken, paperInkToken, strokeToken } from './colors';
import { fillsFor, sharedStyle, strokesFor } from './shared-style';

/** Colours, lines and text of the selected objects, as far as all of them have these. */
const { objects, side } = defineProps<{
  objects: readonly BoardObject[];
  /** Where panels have room without covering the objects. */
  side: 'top' | 'bottom';
}>();
const emit = defineEmits<{ change: [style: Style] }>();

const text = useText();
const formats = useFormats();
const style = computed(() => sharedStyle(objects));
const has = (part: keyof Style) => Object.hasOwn(style.value, part);
/** Several fills count as paper, because its tones are readable everywhere. */
const textToken = computed(() => (style.value.fill === 'none' ? inkToken : paperInkToken));

const styleIcons = { solid: 'lineSolid', dashed: 'lineDashed', dotted: 'lineDotted' } as const;
const alignIcons = { start: 'alignStart', center: 'alignCenter', end: 'alignEnd' } as const;
const verticalIcons = { top: 'alignTop', middle: 'alignMiddle', bottom: 'alignBottom' } as const;

const named = <
  Name extends
    'solid' | 'dashed' | 'dotted' | 'start' | 'center' | 'end' | 'top' | 'middle' | 'bottom',
>(
  ...names: Name[]
) => names.map((value) => ({ value, label: text(`shape.${value}`) }));
const styleItems = computed(() => named('solid', 'dashed', 'dotted'));
const alignItems = computed(() => named('start', 'center', 'end'));
const verticalItems = computed(() => named('top', 'middle', 'bottom'));
const widthItems: { value: number; label: string }[] = shapeStrokeWidths.map((value) => ({
  value,
  label: `${String(value)} px`,
}));
const sizeItems = [12, 14, 18, 26, 32, 40, 64].map((value) => ({ value, label: String(value) }));
const opacityItems = computed(() => {
  const percent = new Intl.NumberFormat(formats.value, { style: 'percent' });
  return [1, 0.75, 0.5, 0.25].map((value) => ({ value, label: percent.format(value) }));
});
</script>

<template>
  <BarPopover v-if="has('fill')" :side="side" :label="text('shape.fill')">
    <template #button><ColorMark :token="style.fill && fillToken(style.fill)" /></template>
    <ColorSwatches
      :colors="fillsFor(objects)"
      :label="text('shape.fill')"
      :token-of="fillToken"
      :chosen="style.fill"
      class="flex-wrap"
      @choose="emit('change', { fill: $event })"
    />
    <ChoiceRow
      v-if="has('opacity')"
      :label="text('shape.opacity')"
      :items="opacityItems"
      :chosen="style.opacity"
      @choose="emit('change', { opacity: $event })"
    />
  </BarPopover>
  <BarPopover v-if="has('stroke')" :side="side" :label="text('shape.stroke')">
    <template #button>
      <ColorMark is-line :token="style.stroke && strokeToken(style.stroke)" />
    </template>
    <ColorSwatches
      :colors="strokesFor(objects)"
      :label="text('shape.stroke')"
      :token-of="strokeToken"
      :chosen="style.stroke"
      class="flex-wrap"
      @choose="emit('change', { stroke: $event })"
    />
    <ChoiceRow
      v-if="has('strokeWidth')"
      :label="text('shape.strokeWidth')"
      :items="widthItems"
      :chosen="style.strokeWidth"
      @choose="emit('change', { strokeWidth: $event })"
    />
    <ChoiceRow
      v-if="has('strokeStyle')"
      v-slot="{ value }"
      :label="text('shape.strokeStyle')"
      :items="styleItems"
      :chosen="style.strokeStyle"
      @choose="emit('change', { strokeStyle: $event })"
    >
      <AppIcon :name="styleIcons[value]" />
    </ChoiceRow>
  </BarPopover>
  <BarPopover
    v-if="has('fontSize')"
    :side="side"
    :label="text('text.sizeNow', { size: style.fontSize ?? '–' })"
  >
    <template #button>
      <span class="text-label" aria-hidden="true">{{ style.fontSize ?? '–' }}</span>
    </template>
    <template #default="{ close }">
      <ChoiceRow
        :label="text('text.size')"
        :items="sizeItems"
        :chosen="style.fontSize"
        @choose="(fontSize) => (emit('change', { fontSize }), close())"
      />
    </template>
  </BarPopover>
  <BarPopover v-if="has('ink')" :side="side" :label="text('text.color')">
    <template #button>
      <AppIcon
        name="text"
        class="border-b-3"
        :style="{ borderColor: style.ink && `var(--zk-color-${textToken(style.ink)})` }"
      />
    </template>
    <ColorSwatches
      :colors="inkColors"
      :label="text('text.color')"
      :token-of="textToken"
      :chosen="style.ink"
      class="flex-wrap"
      @choose="emit('change', { ink: $event })"
    />
  </BarPopover>
  <BarPopover v-if="has('align')" :side="side" :label="text('shape.align')">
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
</template>
