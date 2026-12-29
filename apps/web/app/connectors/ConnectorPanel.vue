<script setup lang="ts">
import { connectorTips, inkColors, shapeStrokeWidths } from '@zukumi/model';
import AppIcon from '~/look/AppIcon.vue';
import BarButton from '~/look/BarButton.vue';
import ColorSwatches from '~/look/ColorSwatches.vue';
import { keyAlong, nextIndex, useRovingFocus } from '~/look/roving-focus';
import ChoiceRow from '~/selection/ChoiceRow.vue';
import { inkToken } from '~/selection/colors';
import type { ChangeByKind } from '~/selection/properties';
import type { ConnectorBar } from './connector-bar';
import RouteChoice from './RouteChoice.vue';
import TipIcon from './TipIcon.vue';

const { bar, part } = defineProps<{
  bar: ConnectorBar;
  part: 'startTip' | 'endTip' | 'line' | 'color';
}>();
const emit = defineEmits<{ change: [change: ChangeByKind['connector']]; close: [] }>();
const text = useText();
const panel = useTemplateRef<HTMLElement>('panel');
const routes = ['straight', 'elbow', 'curved'] as const;
const roving = useRovingFocus(panel, part === 'line' ? routes.length : 1, '[aria-pressed="true"]');

// The popover may already be open when the choices finish loading.
onMounted(() => panel.value?.querySelector<HTMLElement>('button[tabindex="0"]')?.focus());

/** Left and right wrap within one property. Up and down change rows. */
function onKeydown(event: KeyboardEvent): void {
  const { key, target } = event;
  if (part !== 'line' || (key !== 'ArrowLeft' && key !== 'ArrowRight')) {
    roving.onKeydown(event);
    return;
  }
  const hasModifier = [event.altKey, event.ctrlKey, event.metaKey, event.shiftKey].includes(true);
  if (hasModifier || !(target instanceof HTMLButtonElement)) return;
  const row = [...(target.closest('[role="group"]')?.querySelectorAll('button') ?? [])];
  const next = nextIndex(keyAlong(key, panel.value), row.indexOf(target), row.length);
  if (next === null) return;
  event.preventDefault();
  row[next]?.focus();
}

const widths = computed(() =>
  shapeStrokeWidths.map((value: number) => ({ value, label: text('connector.width', { value }) })),
);
const dashIcons = { solid: 'lineSolid', dashed: 'lineDashed', dotted: 'lineDotted' } as const;
const dashes = computed(() =>
  (['solid', 'dashed', 'dotted'] as const).map((value) => ({
    value,
    label: text(`shape.${value}`),
  })),
);

function chooseTip(tip: (typeof connectorTips)[number]): void {
  emit('change', part === 'startTip' ? { startTip: tip } : { endTip: tip });
  emit('close');
}
</script>

<template>
  <div ref="panel" class="flex flex-col gap-3" @keydown="onKeydown" @focusin="roving.onFocusin">
    <template v-if="part === 'line'">
      <RouteChoice
        :routes="routes"
        :chosen="bar.route"
        @choose="emit('change', { route: $event })"
      />
      <ChoiceRow
        v-slot="{ value }"
        :label="text('shape.strokeWidth')"
        :items="widths"
        :chosen="bar.strokeWidth"
        @choose="emit('change', { strokeWidth: $event })"
      >
        <AppIcon name="lineSolid" :style="{ strokeWidth: value }" />
      </ChoiceRow>
      <ChoiceRow
        v-slot="{ value }"
        :label="text('shape.strokeStyle')"
        :items="dashes"
        :chosen="bar.strokeStyle"
        @choose="emit('change', { strokeStyle: $event })"
      >
        <AppIcon :name="dashIcons[value]" />
      </ChoiceRow>
    </template>
    <ColorSwatches
      v-else-if="part === 'color'"
      :colors="inkColors"
      :label="text('connector.color')"
      :token-of="inkToken"
      :chosen="bar.color"
      class="flex-wrap"
      @choose="emit('change', { color: $event })"
    />
    <div v-else class="flex flex-col gap-1">
      <BarButton
        v-for="tip in connectorTips"
        :key="tip"
        :label="text(`connector.tip.${tip}`)"
        :pressed="tip === bar[part]"
        @click="chooseTip(tip)"
      >
        <TipIcon :tip="tip" :is-start="part === 'startTip'" />
      </BarButton>
    </div>
  </div>
</template>
